var FLUSH_TIMEZONE = "America/Los_Angeles";

function lower(text) {
    return String(text === undefined || text === null ? "" : text).toLowerCase();
}

function pad(n) {
    return String(n).padStart(2, "0");
}

function formatCountdown(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return pad(h) + ":" + pad(m) + ":" + pad(s);
}

async function callRpc(name, args) {
    if (!sb) return { error: NO_CONNECTION };
    try {
        var res = await sb.rpc(name, args || {});
        if (res.error) {
            return { error: res.error.code ? "refused" : NO_CONNECTION, code: res.error.code || "" };
        }
        return { data: res.data };
    } catch (e) {
        return { error: NO_CONNECTION };
    }
}

function forumNames() {
    return STATE && STATE.forums ? STATE.forums : [];
}

function getForum(name) {
    var n = lower(String(name || "").trim());
    var found = forumNames().filter(function (f) { return lower(f) === n; })[0];
    return found ? { name: found } : null;
}

function groupsOf() {
    return STATE && STATE.groups ? STATE.groups : [];
}

function getGroup(name) {
    var n = lower(String(name || "").trim());
    return groupsOf().filter(function (g) { return lower(g.name) === n; })[0] || null;
}

async function createGroup(name, password) {
    var res = await callRpc("create_group", { p_name: String(name || "").trim(), p_password: password || "" });
    if (res.error) return { ok: false, error: res.error === "refused" ? "Log in first." : res.error };
    if (!res.data.ok) return { ok: false, error: res.data.error };
    await loadState(true);
    return { ok: true, name: res.data.name };
}

async function joinGroup(name, password) {
    var res = await callRpc("join_group", { p_name: String(name || "").trim(), p_password: password || "" });
    if (res.error) return { ok: false, error: res.error === "refused" ? "Log in first." : res.error };
    if (!res.data.ok) return { ok: false, error: res.data.error };
    await loadState(true);
    return { ok: true, name: res.data.name };
}

var IMAGE_URL = /^data:image\/(jpeg|png|gif);base64,[A-Za-z0-9+\/=]+$/;

async function listPosts(options) {
    options = options || {};
    var res = await callRpc("list_posts", {
        p_forum: options.forum || null,
        p_group: options.group || null,
        p_public_only: !!options.publicOnly,
        p_limit: 50
    });
    if (res.error) return { posts: [], error: NO_CONNECTION };
    return { posts: res.data || [] };
}

async function addPost(post) {
    var forums = [];
    var groups = [];
    post.groups.forEach(function (g) {
        (g.type === "public" ? forums : groups).push(g.name);
    });
    var res = await callRpc("create_post", {
        p_title: post.title,
        p_body: post.body,
        p_image: post.image || null,
        p_forums: forums,
        p_groups: groups
    });
    if (res.error) return { ok: false, error: res.error === "refused" ? "Log in first." : res.error };
    if (!res.data.ok) return { ok: false, error: res.data.error };
    return { ok: true };
}

function likeBlock(post) {
    var me = getMe();
    if (!me) return "log in to like posts";
    if (me.banned_everywhere) return "you cant like posts no more bru";
    var inBannedForum = (post.forums || []).some(function (f) {
        return (me.banned_forums || []).some(function (b) { return lower(b) === lower(f); });
    });
    if (inBannedForum) return "ur banned from liking posts in this forum WOOHOO";
    return "";
}

async function likePost(id) {
    var res = await callRpc("like_post", { p_post: id });
    if (res.error) return { ok: false, error: res.error === "refused" ? "log in to like posts" : res.error };
    if (!res.data.ok) return { ok: false, error: res.data.error };
    return { ok: true };
}

function buildPostElement(post, me, rerender) {
    var el = document.createElement("div");
    el.className = "post";

    var title = document.createElement("h3");
    linkifyInto(title, post.title);

    var places = (post.forums || []).concat((post.groups || []).map(function (g) {
        return g.name + " (private)";
    })).join(", ");
    var meta = document.createElement("small");
    meta.textContent = "by " + post.author + " · " + new Date(post.created_at).toLocaleString() + " · " + places;

    var body = document.createElement("p");
    linkifyInto(body, post.body);
    body.style.whiteSpace = "pre-wrap";

    var picture = null;
    if (post.image && IMAGE_URL.test(post.image)) {
        picture = document.createElement("img");
        picture.className = "postimg";
        picture.src = post.image;
        picture.alt = "image in this post";
    }

    var likes = post.likes || [];
    var liked = !!me && likes.some(function (name) { return lower(name) === lower(me); });
    var reason = likeBlock(post);
    var like = document.createElement("button");
    like.className = "likebtn";
    like.textContent = (liked ? "liked  " : "like  ") + likes.length;
    like.disabled = liked || !!reason;
    like.title = liked ? "sorry but you cant unlike" : (reason || "because likes are permanent yfm");
    like.addEventListener("click", async function () {
        like.disabled = true;
        var result = await likePost(post.id);
        if (!result.ok && result.error) alert(result.error);
        rerender();
    });

    el.appendChild(title);
    el.appendChild(meta);
    el.appendChild(body);
    if (picture) el.appendChild(picture);
    el.appendChild(like);
    return el;
}

var TAG_PATTERN = "(^|[^\\p{L}\\p{N}_&])#([\\p{L}\\p{N}_]+)";

function extractTags(text) {
    var tags = [];
    var re = new RegExp(TAG_PATTERN, "gu");
    var source = String(text || "");
    var m;
    while ((m = re.exec(source))) {
        var tag = m[2].toLowerCase();
        if (tags.indexOf(tag) === -1) tags.push(tag);
    }
    return tags;
}

function linkifyInto(el, text) {
    text = String(text || "");
    var re = new RegExp(TAG_PATTERN, "gu");
    var last = 0;
    var m;
    while ((m = re.exec(text))) {
        var start = m.index + m[1].length;
        if (start > last) el.appendChild(document.createTextNode(text.slice(last, start)));
        var link = document.createElement("a");
        link.href = "search.html?q=" + encodeURIComponent("#" + m[2]);
        link.textContent = "#" + m[2];
        el.appendChild(link);
        last = start + 1 + m[2].length;
    }
    if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
}

async function searchPosts(query) {
    var words = [];
    var tags = [];
    var authors = [];
    String(query || "").trim().split(/\s+/).forEach(function (token) {
        if (!token) return;
        var tag = token.charAt(0) === "#" ? extractTags(token) : [];
        if (token.charAt(0) === "@" && token.length > 1) {
            authors.push(lower(token.slice(1)));
        } else if (tag.length) {
            tags.push(tag[0]);
        } else {
            words.push(lower(token));
        }
    });
    if (!words.length && !tags.length && !authors.length) return { posts: [] };
    var res = await callRpc("search_posts", {
        p_words: words.slice(0, 10),
        p_tags: tags.slice(0, 10),
        p_authors: authors.slice(0, 10)
    });
    if (res.error) return { posts: [], error: NO_CONNECTION };
    return { posts: res.data || [] };
}

var IMAGE_MAX_SIDE = 800;
var IMAGE_MAX_UPLOAD = 10 * 1024 * 1024;
var GIF_MAX_BYTES = 300 * 1024;

function readFileAsDataURL(file) {
    return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(reader.result); };
        reader.onerror = function () { reject(reader.error); };
        reader.readAsDataURL(file);
    });
}

function loadImageElement(src) {
    return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () { resolve(img); };
        img.onerror = function () { reject(new Error("not an image")); };
        img.src = src;
    });
}

async function prepareImage(file) {
    if (!file) return { ok: true, dataUrl: "" };
    var ext = lower((/\.([^.]+)$/.exec(file.name) || [])[1]);
    if (["jpg", "jpeg", "gif", "png"].indexOf(ext) === -1 ||
        (file.type && !/^image\/(jpeg|png|gif)$/.test(file.type))) {
        return { ok: false, error: "the image gotta be .jpg, .jpeg, .gif or .png type files" };
    }
    if (file.size > IMAGE_MAX_UPLOAD) return { ok: false, error: "nope this image is over 10mb" };
    var failed = { ok: false, error: "ah i couldnt read the image" };
    try {
        var original = await readFileAsDataURL(file);
        var img = await loadImageElement(original);
        if (ext === "gif") {
            if (file.size > GIF_MAX_BYTES) {
                return { ok: false, error: "gifs can only go up to 300kb, they cant be compressed without ruining the animation yh so uh" };
            }
            var gifUrl = "data:image/gif;base64," + original.slice(original.indexOf(",") + 1);
            return IMAGE_URL.test(gifUrl) ? { ok: true, dataUrl: gifUrl } : failed;
        }
        var scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        var dataUrl = canvas.toDataURL("image/jpeg", 0.8);
        if (dataUrl.length > 590000) return { ok: false, error: "That image is too detailed to store. Try a smaller one." };
        return IMAGE_URL.test(dataUrl) ? { ok: true, dataUrl: dataUrl } : failed;
    } catch (e) {
        return failed;
    }
}

function canUseTerminal(forum) {
    var me = getMe();
    if (!me) return false;
    if (me.is_owner || me.global_mod) return true;
    return !!forum && (me.mod_forums || []).some(function (f) { return lower(f) === lower(forum); });
}

function tokenize(line) {
    var tokens = [];
    var re = /"([^"]*)"|(\S+)/g;
    var m;
    while ((m = re.exec(line))) {
        tokens.push({ text: m[1] !== undefined ? m[1] : m[2], quoted: m[1] !== undefined });
    }
    return tokens;
}

function fail() {
    return { ok: false, message: "invalid command" };
}

async function runCommand(line, forum) {
    var tokens = tokenize(String(line || ""));
    if (!tokens.length || tokens[0].quoted) return fail();
    var command = tokens[0].text.toLowerCase();
    var args = tokens.slice(1);
    var name = null;
    var params = null;

    if (command === "settimer") {
        var m = args.length === 1 && !args[0].quoted ? /^(\d{1,2}):(\d{2})$/.exec(args[0].text) : null;
        if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return fail();
        name = "cmd_settimer";
        params = { p_hour: Number(m[1]), p_minute: Number(m[2]) };
    } else if (command == "flush") {
        if (args.length !== 0) return fail();
        name = "cmd_flush";
        params = { p_hour: 0, p_minute: 0 };
    } else if (command === "ban") {
        if (args.length < 1 || args.length > 2) return fail();
        name = "cmd_ban";
        params = { p_user: args[0].text, p_forum: args[1] ? args[1].text : null, p_ctx: forum || null };
    } else if (command === "mod") {
        if (args.length < 1 || args.length > 2) return fail();
        name = "cmd_mod";
        params = { p_user: args[0].text, p_forum: args[1] ? args[1].text : null };
    } else if (command === "unmod") {
        if (args.length !== 1) return fail();
        name = "cmd_unmod";
        params = { p_user: args[0].text };
    } else if (command === "create" || command === "delete") {
        if (args.length !== 2 || args[0].quoted || lower(args[0].text) !== "forum") return fail();
        name = command === "create" ? "cmd_create_forum" : "cmd_delete_forum";
        params = { p_name: args[1].text, p_ctx: forum || null };
    } else if (command === "restrict" || command === "unrestrict") {
        if (args.length !== 1) return fail();
        name = command === "restrict" ? "cmd_restrict" : "cmd_unrestrict";
        params = { p_word: args[0].text, p_ctx: forum || null };
    } else {
        return fail();
    }

    var res = await callRpc(name, params);
    if (res.error === NO_CONNECTION) return { ok: false, message: NO_CONNECTION, offline: true };
    if (res.error) return fail();
    await loadState(true);
    return { ok: true, message: String(res.data) };
}

function mountTerminal(container, forum) {
    container.textContent = "";
    var me = getCurrentUser();
    if (!canUseTerminal(forum)) {
        container.hidden = true;
        return;
    }
    container.hidden = false;
    var owner = !!getMe().is_owner;

    var box = document.createElement("div");
    box.className = "terminal";

    var title = document.createElement("div");
    title.className = "termtitle";
    title.textContent = "Terminal: " + me + (forum ? " (in " + forum + ")" : "");

    var log = document.createElement("pre");
    log.className = "termlog";

    var form = document.createElement("form");
    var input = document.createElement("input");
    input.type = "text";
    input.className = "terminput";
    input.autocomplete = "off";
    input.setAttribute("aria-label", "terminal command");
    var run = document.createElement("button");
    run.type = "submit";
    run.className = "wide";
    run.textContent = "Run";
    form.appendChild(input);
    form.appendChild(run);

    var hint = document.createElement("small");
    hint.textContent = "operands: " + (owner ? "settimer, flushthewholedangsite, mod, unmod, " : "") +
        "ban, create forum, delete forum, restrict, unrestrict";

    var busy = false;
    form.addEventListener("submit", async function (e) {
        e.preventDefault();
        var line = input.value.trim();
        if (!line || busy) return;
        busy = true;
        input.value = "";
        var result = await runCommand(line, forum);
        busy = false;
        log.textContent += "> " + line + "\n" + result.message + "\n";
        log.scrollTop = log.scrollHeight;
        if (result.ok) {
            document.dispatchEvent(new Event("garcom:changed"));
        } else {
            alert(result.message);
        }
    });

    box.appendChild(title);
    box.appendChild(log);
    box.appendChild(form);
    box.appendChild(hint);
    container.appendChild(box);
}

function startFlushTimer() {
    var box = document.createElement("div");
    box.id = "flushtimer";
    box.textContent = "Site flush in --:--:--";
    document.body.appendChild(box);

    var lastCheck = 0;
    var checking = false;

    async function check() {
        if (checking || Date.now() - lastCheck < 4000) return;
        checking = true;
        lastCheck = Date.now();
        var before = STATE && STATE.settings ? STATE.settings.next_flush : null;
        await loadState(true);
        checking = false;
        var after = STATE && STATE.settings ? STATE.settings.next_flush : null;
        if (before && after && before !== after) document.dispatchEvent(new Event("garcom:flush"));
    }

    function tick() {
        var s = STATE && STATE.settings;
        if (!s || !s.next_flush) {
            box.textContent = "Site flush in --:--:--";
            if (STATE && STATE.error) box.title = STATE.error;
            return;
        }
        var left = Date.parse(s.next_flush) - (Date.now() + SERVER_OFFSET);
        box.textContent = "Site flush in " + formatCountdown(left);
        box.title = "Every day at " + pad(s.flush_hour) + ":" + pad(s.flush_minute) +
            " Pacific time, all posts, all groups and all regular accounts are deleted. Mods and olsen stay.";
        if (left <= 0) check();
    }

    loadState().then(tick);
    setInterval(tick, 1000);

    var lastRefresh = Date.now();
    document.addEventListener("visibilitychange", async function () {
        if (document.visibilityState !== "visible" || Date.now() - lastRefresh < 15000) return;
        lastRefresh = Date.now();
        await loadState(true);
        document.dispatchEvent(new Event("garcom:changed"));
    });
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startFlushTimer);
} else {
    startFlushTimer();
}
