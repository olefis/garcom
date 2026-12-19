// Site-wide helpers: forums, groups, posts, likes, bans, mods, restricted words,
// the terminal for olsen and mods, and the daily flush with its countdown.
// Every page loads this file after auth.js.
//
// DEMO ONLY: everything below is stored in this browser's localStorage, so
// bans, mods, groups and the flush only affect this one browser, and the
// "olsen" check is only a username check. A real version needs a server that
// holds this data and checks who is allowed to do what. The pages only call
// the functions in this file, so a backend can replace the storage later.

var OWNER = "olsen"; // the one account that always has the terminal

var POSTS_KEY = "garcom_posts";
var FORUMS_KEY = "garcom_forums";
var GROUPS_KEY = "garcom_groups";
var MODS_KEY = "garcom_mods";
var BANS_KEY = "garcom_bans";
var WORDS_KEY = "garcom_words";
var SETTINGS_KEY = "garcom_settings";

// The flush time is a time of day in this zone: PST in winter, PDT in summer.
var FLUSH_TIMEZONE = "America/Los_Angeles";

// ---------------------------------------------------------------- basics

function lower(text) {
    return String(text === undefined || text === null ? "" : text).toLowerCase();
}

function readJSON(key, fallback) {
    try {
        var value = JSON.parse(localStorage.getItem(key));
        return value === null || value === undefined ? fallback : value;
    } catch (e) {
        return fallback;
    }
}

function writeJSON(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch (e) {
        return false;
    }
}

function pad(n) {
    return String(n).padStart(2, "0");
}

function sameForum(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return lower(a) === lower(b);
}

// ---------------------------------------------------------------- time

var pacificFormat = new Intl.DateTimeFormat("en-US", {
    timeZone: FLUSH_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
});

function pacificParts(ms) {
    var parts = {};
    pacificFormat.formatToParts(new Date(ms)).forEach(function (p) {
        parts[p.type] = p.value;
    });
    return parts;
}

function secondsSincePacificMidnight(ms) {
    var p = pacificParts(ms);
    return Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second);
}

// The next moment (in ms) after `after` when the Pacific clock reads hour:minute.
function nextOccurrence(hour, minute, after) {
    after = Math.floor(after / 1000) * 1000;
    var target = hour * 3600 + minute * 60;
    var delta = target - secondsSincePacificMidnight(after);
    if (delta <= 0) delta += 86400;
    var t = after + delta * 1000;
    // Days with a clock change are 23 or 25 hours long, so nudge onto the real time.
    var off = secondsSincePacificMidnight(t) - target;
    if (off > 43200) off -= 86400;
    if (off < -43200) off += 86400;
    return t - off * 1000;
}

function formatCountdown(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return pad(h) + ":" + pad(m) + ":" + pad(s);
}

// ---------------------------------------------------------------- the flush

function getSettings() {
    var s = readJSON(SETTINGS_KEY, {});
    if (typeof s.hour !== "number") s.hour = 0;
    if (typeof s.minute !== "number") s.minute = 0;
    return s;
}

function saveSettings(settings) {
    return writeJSON(SETTINGS_KEY, settings);
}

// Deletes every post, every group, and every account except olsen and the mods.
// Forums, mods, bans and restricted words stay.
function runFlush() {
    writeJSON(POSTS_KEY, []);
    writeJSON(GROUPS_KEY, {});
    var keep = {};
    keep[OWNER] = true;
    readJSON(MODS_KEY, []).forEach(function (g) { keep[lower(g.user)] = true; });
    var users = readJSON(USERS_KEY, {}); // USERS_KEY comes from auth.js
    Object.keys(users).forEach(function (key) {
        if (!keep[key]) delete users[key];
    });
    writeJSON(USERS_KEY, users);
}

// Runs the flush if its time has passed. Returns true if it just ran.
function ensureFlushed() {
    var s = getSettings();
    var now = Date.now();
    if (typeof s.nextFlush !== "number") {
        s.nextFlush = nextOccurrence(s.hour, s.minute, now);
        saveSettings(s);
        return false;
    }
    if (now < s.nextFlush) return false;
    runFlush();
    s.nextFlush = nextOccurrence(s.hour, s.minute, now);
    saveSettings(s);
    return true;
}

// ---------------------------------------------------------------- forums and groups

function loadForums() {
    var forums = readJSON(FORUMS_KEY, null);
    if (!Array.isArray(forums)) {
        forums = [{ name: "forum1", createdBy: OWNER }, { name: "forum2", createdBy: OWNER }];
        writeJSON(FORUMS_KEY, forums);
    }
    return forums;
}

function getForum(name) {
    var n = lower(String(name || "").trim());
    return loadForums().find(function (f) { return lower(f.name) === n; }) || null;
}

function loadGroups() {
    ensureFlushed();
    return readJSON(GROUPS_KEY, {});
}

function getGroup(name) {
    return loadGroups()[lower(String(name || "").trim())] || null;
}

function isMember(group, username) {
    var u = lower(username);
    return !!group && !!username && group.members.some(function (m) { return lower(m) === u; });
}

function groupsOf(username) {
    var groups = loadGroups();
    return Object.keys(groups).map(function (k) { return groups[k]; }).filter(function (g) {
        return isMember(g, username);
    });
}

// Forums and groups share one list of names, because the post form takes both.
function nameTaken(name) {
    return !!getForum(name) || !!getGroup(name);
}

function nameProblem(name) {
    if (!name) return "Enter a name.";
    if (name.length > 30) return "Names can be at most 30 characters.";
    if (!/^[A-Za-z0-9 _-]+$/.test(name)) return "Use only letters, numbers, spaces, - and _ in names.";
    return "";
}

// Returns { ok: true, name } or { ok: false, error }
async function createGroup(name, password, username) {
    ensureFlushed();
    if (!username) return { ok: false, error: "Log in first." };
    name = String(name || "").trim();
    var problem = nameProblem(name);
    if (problem) return { ok: false, error: problem };
    if (!password) return { ok: false, error: "Enter a password for the group." };
    if (nameTaken(name)) return { ok: false, error: "That group name is taken." };
    var salt, hash;
    try {
        salt = makeSalt(); // from auth.js
        hash = await hashPassword(password, salt);
    } catch (e) {
        return { ok: false, error: "Couldn't set the password in this browser (it needs https or localhost)." };
    }
    if (nameTaken(name)) return { ok: false, error: "That group name is taken." };
    var groups = readJSON(GROUPS_KEY, {});
    groups[lower(name)] = {
        name: name,
        salt: salt,
        hash: hash,
        createdBy: username,
        createdAt: Date.now(),
        members: [username]
    };
    if (!writeJSON(GROUPS_KEY, groups)) return { ok: false, error: "Couldn't save the group in this browser." };
    return { ok: true, name: name };
}

// Returns { ok: true, name } or { ok: false, error }
async function joinGroup(name, password, username) {
    ensureFlushed();
    if (!username) return { ok: false, error: "Log in first." };
    var found = getGroup(name);
    if (!found) return { ok: false, error: "There is no group by that name." };
    var hash;
    try {
        hash = await hashPassword(password || "", found.salt);
    } catch (e) {
        return { ok: false, error: "Couldn't check the password in this browser (it needs https or localhost)." };
    }
    if (hash !== found.hash) return { ok: false, error: "The password is wrong." };
    var groups = readJSON(GROUPS_KEY, {});
    var group = groups[lower(found.name)];
    if (!group) return { ok: false, error: "There is no group by that name." };
    if (!isMember(group, username)) {
        group.members.push(username);
        writeJSON(GROUPS_KEY, groups);
    }
    return { ok: true, name: group.name };
}

// ---------------------------------------------------------------- bans and restricted words

// isBanned(user) is true only for a ban from everything.
// isBanned(user, forum) is also true for a ban from that forum.
function isBanned(username, forum) {
    var u = lower(username);
    return readJSON(BANS_KEY, []).some(function (b) {
        return lower(b.user) === u && (!b.forum || (!!forum && lower(b.forum) === lower(forum)));
    });
}

// Returns the first restricted word found in the text, or "".
function restrictedWordIn(text) {
    var lowered = lower(text);
    var found = "";
    readJSON(WORDS_KEY, []).some(function (entry) {
        var escaped = entry.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (new RegExp("(^|\\W)" + escaped + "($|\\W)").test(lowered)) {
            found = entry.word;
            return true;
        }
        return false;
    });
    return found;
}

// ---------------------------------------------------------------- posts and likes

// Pictures are stored inside the post as a data URL, and only these three kinds are accepted.
var IMAGE_URL = /^data:image\/(jpeg|png|gif);base64,[A-Za-z0-9+\/=]+$/;

function loadPosts() {
    ensureFlushed();
    return readJSON(POSTS_KEY, []);
}

// post = { author, title, body, image (optional data URL), groups: [{ name, type }] }.
// Returns { ok } or { ok: false, error }.
function addPost(post) {
    ensureFlushed();
    var author = post.author;
    if (isBanned(author)) return { ok: false, error: "You're banned from posting." };
    var hasForum = false;
    for (var i = 0; i < post.groups.length; i++) {
        var target = post.groups[i];
        if (target.type === "public") {
            if (!getForum(target.name)) return { ok: false, error: "The forum " + target.name + " doesn't exist anymore." };
            if (isBanned(author, target.name)) return { ok: false, error: "You're banned from " + target.name + "." };
            hasForum = true;
        } else {
            var group = getGroup(target.name);
            if (!group) return { ok: false, error: "The group " + target.name + " doesn't exist anymore." };
            if (!isMember(group, author)) return { ok: false, error: "You're not a member of " + target.name + "." };
        }
    }
    // Restricted words only apply to forums, never to private groups.
    if (hasForum && restrictedWordIn(post.title + " " + post.body)) {
        return { ok: false, error: "Your post has a word that is restricted in forums." };
    }
    var image = post.image || "";
    if (image && !IMAGE_URL.test(image)) return { ok: false, error: "That image isn't valid." };
    var posts = readJSON(POSTS_KEY, []);
    posts.push({
        id: Date.now() + "-" + Math.random().toString(36).slice(2, 8),
        author: author,
        title: post.title,
        body: post.body,
        image: image,
        groups: post.groups,
        likes: [],
        createdAt: new Date().toISOString()
    });
    if (!writeJSON(POSTS_KEY, posts)) return { ok: false, error: "Couldn't save the post in this browser." };
    return { ok: true };
}

// "" if this user may like this post, otherwise the reason they can't.
function likeBlock(post, username) {
    if (!username) return "Log in to like posts";
    if (isBanned(username)) return "You're banned from liking posts";
    var inBannedForum = post.groups.some(function (g) {
        return g.type === "public" && isBanned(username, g.name);
    });
    if (inBannedForum) return "You're banned from liking posts in this forum";
    return "";
}

// A like is permanent: there is deliberately no function that removes one.
function likePost(id, username) {
    ensureFlushed();
    var posts = readJSON(POSTS_KEY, []);
    var post = posts.find(function (p) { return p.id === id; });
    if (!post) return { ok: false, error: "That post is gone." };
    var reason = likeBlock(post, username);
    if (reason) return { ok: false, error: reason };
    post.likes = post.likes || [];
    var already = post.likes.some(function (name) { return lower(name) === lower(username); });
    if (already) return { ok: false, error: "You already liked this." };
    post.likes.push(username);
    if (!writeJSON(POSTS_KEY, posts)) return { ok: false, error: "Couldn't save the like in this browser." };
    return { ok: true };
}

// Builds the HTML for one post. `rerender` is called after a like.
function buildPostElement(post, me, rerender) {
    var el = document.createElement("div");
    el.className = "post";

    var title = document.createElement("h3");
    linkifyInto(title, post.title);

    // Private group names are only shown to that group's members.
    var places = post.groups.filter(function (g) {
        if (g.type === "public") return true;
        return isMember(getGroup(g.name), me);
    }).map(function (g) {
        return g.name + (g.type === "private" ? " (private)" : "");
    }).join(", ");
    var meta = document.createElement("small");
    meta.textContent = "by " + post.author + " · " + new Date(post.createdAt).toLocaleString() + " · " + places;

    var body = document.createElement("p");
    linkifyInto(body, post.body);
    body.style.whiteSpace = "pre-wrap";

    var picture = null;
    if (post.image && IMAGE_URL.test(post.image)) {
        picture = document.createElement("img");
        picture.className = "postimg";
        picture.src = post.image;
        picture.alt = "Image attached to this post";
    }

    var likes = post.likes || [];
    var liked = !!me && likes.some(function (name) { return lower(name) === lower(me); });
    var reason = likeBlock(post, me);
    var like = document.createElement("button");
    like.className = "likebtn";
    like.textContent = (liked ? "Liked ♥ " : "Like ♡ ") + likes.length;
    like.disabled = liked || !!reason;
    like.title = liked ? "You liked this. Likes can't be undone." : (reason || "Likes are permanent once clicked");
    like.addEventListener("click", function () {
        var result = likePost(post.id, me);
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

// ---------------------------------------------------------------- hashtags and search

// A hashtag is # followed by letters, numbers or _ (any language), not stuck to the end of a word.
var TAG_PATTERN = "(^|[^\\p{L}\\p{N}_&])#([\\p{L}\\p{N}_]+)";

// "Love #Cats and #dogs" -> ["cats", "dogs"]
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

// Puts `text` into `el`, turning each #hashtag into a link that searches for it.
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

// Posts anyone can see (they went to a forum) plus private-group posts for that group's members.
function canSeePost(post, me) {
    return post.groups.some(function (g) {
        return g.type === "public" || isMember(getGroup(g.name), me);
    });
}

// Words match the title and text, #tags must be hashtags in the post, @name means posts by that user.
// Mixed searches need everything to match. Returns the posts you can see, newest first.
function searchPosts(query, me) {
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
    if (!words.length && !tags.length && !authors.length) return [];
    return loadPosts().filter(function (post) {
        if (!canSeePost(post, me)) return false;
        if (authors.length && authors.indexOf(lower(post.author)) === -1) return false;
        var text = post.title + " " + post.body;
        var found = extractTags(text);
        var plain = lower(text);
        return tags.every(function (t) { return found.indexOf(t) !== -1; }) &&
            words.every(function (w) { return plain.indexOf(w) !== -1; });
    }).reverse();
}

// ---------------------------------------------------------------- images

var IMAGE_MAX_SIDE = 1000;          // photos are shrunk so the longest side is at most this many pixels
var IMAGE_MAX_UPLOAD = 10 * 1024 * 1024;
var GIF_MAX_BYTES = 300 * 1024;     // GIFs can't be shrunk without losing the animation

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

// Turns the file picked in an <input type="file"> into a data URL small enough to store in the post.
// No file is fine (returns an empty dataUrl). Returns { ok: true, dataUrl } or { ok: false, error }.
async function prepareImage(file) {
    if (!file) return { ok: true, dataUrl: "" };
    var ext = lower((/\.([^.]+)$/.exec(file.name) || [])[1]);
    if (["jpg", "jpeg", "gif", "png"].indexOf(ext) === -1 ||
        (file.type && !/^image\/(jpeg|png|gif)$/.test(file.type))) {
        return { ok: false, error: "Images must be .jpg, .jpeg, .gif or .png files." };
    }
    if (file.size > IMAGE_MAX_UPLOAD) return { ok: false, error: "That image is over 10 MB." };
    var failed = { ok: false, error: "Couldn't read that image." };
    try {
        var original = await readFileAsDataURL(file);
        var img = await loadImageElement(original); // also proves it really is an image
        if (ext === "gif") {
            if (file.size > GIF_MAX_BYTES) {
                return { ok: false, error: "GIFs can be at most 300 KB. They can't be shrunk without losing the animation." };
            }
            var gifUrl = "data:image/gif;base64," + original.slice(original.indexOf(",") + 1);
            return IMAGE_URL.test(gifUrl) ? { ok: true, dataUrl: gifUrl } : failed;
        }
        var scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff"; // transparent PNG areas become white
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        var dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        return IMAGE_URL.test(dataUrl) ? { ok: true, dataUrl: dataUrl } : failed;
    } catch (e) {
        return failed;
    }
}

// ---------------------------------------------------------------- terminal: who can use it

function isOwner(username) {
    return username === OWNER;
}

function modGrants(username) {
    var u = lower(username);
    return readJSON(MODS_KEY, []).filter(function (g) { return lower(g.user) === u; });
}

function hasGlobalGrant(username) {
    return modGrants(username).some(function (g) { return !g.scope; });
}

// `forum` is the forum page the terminal is on, or null on the home page.
function canUseTerminal(username, forum) {
    if (!username) return false;
    if (isOwner(username)) return true;
    return modGrants(username).some(function (g) {
        return !g.scope || (!!forum && lower(g.scope) === lower(forum));
    });
}

// ---------------------------------------------------------------- terminal: commands

// "create forum \"my forum\"" -> [{text:"create"}, {text:"forum"}, {text:"my forum", quoted:true}]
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

function done(message) {
    return { ok: true, message: message };
}

// Deletes a forum, and everything that pointed at it.
function removeForum(name) {
    var n = lower(name);
    writeJSON(FORUMS_KEY, loadForums().filter(function (f) { return lower(f.name) !== n; }));
    var posts = readJSON(POSTS_KEY, []).map(function (p) {
        p.groups = p.groups.filter(function (g) { return !(g.type === "public" && lower(g.name) === n); });
        return p;
    }).filter(function (p) { return p.groups.length > 0; });
    writeJSON(POSTS_KEY, posts);
    writeJSON(MODS_KEY, readJSON(MODS_KEY, []).filter(function (g) { return !(g.scope && lower(g.scope) === n); }));
    writeJSON(BANS_KEY, readJSON(BANS_KEY, []).filter(function (b) { return !(b.forum && lower(b.forum) === n); }));
}

function cmdSettimer(args, owner) {
    if (!owner || args.length !== 1 || args[0].quoted) return fail();
    var m = /^(\d{1,2}):(\d{2})$/.exec(args[0].text);
    if (!m) return fail();
    var hour = Number(m[1]);
    var minute = Number(m[2]);
    if (hour > 23 || minute > 59) return fail();
    saveSettings({ hour: hour, minute: minute, nextFlush: nextOccurrence(hour, minute, Date.now()) });
    return done("flush time set to " + pad(hour) + ":" + pad(minute) + " Pacific");
}

function cmdBan(args, actor, limit) {
    if (args.length < 1 || args.length > 2) return fail();
    var target = findUser(args[0].text); // from auth.js
    if (!target) return fail();
    if (target.username === OWNER || lower(target.username) === lower(actor)) return fail();
    if (!isOwner(actor) && modGrants(target.username).length) return fail();
    var forumName = null;
    if (args[1]) {
        var asked = getForum(args[1].text);
        if (!asked) return fail();
        forumName = asked.name;
    }
    if (limit) {
        // a mod who is only a mod of one forum can only ban from that forum
        var own = getForum(limit);
        if (!own || (forumName && !sameForum(forumName, own.name))) return fail();
        forumName = own.name;
    }
    var bans = readJSON(BANS_KEY, []);
    var exists = bans.some(function (b) {
        return lower(b.user) === lower(target.username) && sameForum(b.forum, forumName);
    });
    if (exists) return done(target.username + " is already banned" + (forumName ? " from " + forumName : ""));
    bans.push({ user: target.username, forum: forumName, by: actor });
    writeJSON(BANS_KEY, bans);
    return done("banned " + target.username + (forumName ? " from " + forumName : ""));
}

function cmdMod(args, actor, owner) {
    if (!owner || args.length < 1 || args.length > 2) return fail();
    var target = findUser(args[0].text);
    if (!target || target.username === OWNER) return fail();
    var scope = null;
    if (args[1]) {
        var asked = getForum(args[1].text);
        if (!asked) return fail();
        scope = asked.name;
    }
    var mods = readJSON(MODS_KEY, []);
    var exists = mods.some(function (g) {
        return lower(g.user) === lower(target.username) && sameForum(g.scope, scope);
    });
    if (exists) return done(target.username + " is already a mod" + (scope ? " of " + scope : ""));
    mods.push({ user: target.username, scope: scope, by: actor });
    writeJSON(MODS_KEY, mods);
    return done(target.username + " is now a mod" + (scope ? " of " + scope : ""));
}

function cmdUnmod(args, owner) {
    if (!owner || args.length !== 1) return fail();
    var target = findUser(args[0].text);
    if (!target || !modGrants(target.username).length) return fail();
    var u = lower(target.username);
    writeJSON(MODS_KEY, readJSON(MODS_KEY, []).filter(function (g) { return lower(g.user) !== u; }));
    // everything they made goes: their forums, their word restrictions, their bans
    loadForums().filter(function (f) { return lower(f.createdBy) === u; }).forEach(function (f) {
        removeForum(f.name);
    });
    writeJSON(WORDS_KEY, readJSON(WORDS_KEY, []).filter(function (w) { return lower(w.by) !== u; }));
    writeJSON(BANS_KEY, readJSON(BANS_KEY, []).filter(function (b) { return lower(b.by) !== u; }));
    return done(target.username + " is a regular user again");
}

function cmdCreateForum(args, actor) {
    if (args.length !== 2 || args[0].quoted || lower(args[0].text) !== "forum") return fail();
    var name = args[1].text.trim();
    if (nameProblem(name) || nameTaken(name)) return fail();
    var forums = loadForums();
    forums.push({ name: name, createdBy: actor });
    writeJSON(FORUMS_KEY, forums);
    return done("created forum " + name);
}

function cmdDeleteForum(args, limit) {
    if (args.length !== 2 || args[0].quoted || lower(args[0].text) !== "forum") return fail();
    var forum = getForum(args[1].text);
    if (!forum) return fail();
    if (limit && !sameForum(limit, forum.name)) return fail();
    removeForum(forum.name);
    return done("deleted forum " + forum.name);
}

function cmdRestrict(args, actor, add) {
    if (args.length !== 1) return fail();
    var word = args[0].text.trim().toLowerCase();
    if (!word || /\s/.test(word)) return fail();
    var words = readJSON(WORDS_KEY, []);
    var index = words.findIndex(function (w) { return w.word === word; });
    if (add) {
        if (index !== -1) return done(word + " is already restricted");
        words.push({ word: word, by: actor });
        writeJSON(WORDS_KEY, words);
        return done("restricted " + word + " in every forum");
    }
    if (index === -1) return fail();
    words.splice(index, 1);
    writeJSON(WORDS_KEY, words);
    return done("unrestricted " + word);
}

// Runs one terminal command. Returns { ok, message }; message is "invalid command" on any failure.
// `actor` is the signed-in username, `forum` is the forum page the terminal is on (or null).
function runCommand(line, actor, forum) {
    ensureFlushed();
    if (!canUseTerminal(actor, forum)) return fail();
    var tokens = tokenize(String(line || ""));
    if (!tokens.length || tokens[0].quoted) return fail();
    var command = tokens[0].text.toLowerCase();
    var args = tokens.slice(1);
    var owner = isOwner(actor);
    // a mod who is only a mod of one forum is confined to that forum
    var limit = (owner || hasGlobalGrant(actor)) ? null : forum;

    switch (command) {
        case "settimer": return cmdSettimer(args, owner);
        case "ban": return cmdBan(args, actor, limit);
        case "mod": return cmdMod(args, actor, owner);
        case "unmod": return cmdUnmod(args, owner);
        case "create": return cmdCreateForum(args, actor);
        case "delete": return cmdDeleteForum(args, limit);
        case "restrict": return cmdRestrict(args, actor, true);
        case "unrestrict": return cmdRestrict(args, actor, false);
        default: return fail();
    }
}

// Draws the terminal into `container`, or hides the container if this user can't use it.
function mountTerminal(container, forum) {
    container.textContent = "";
    var me = getCurrentUser();
    if (!canUseTerminal(me, forum)) {
        container.hidden = true;
        return;
    }
    container.hidden = false;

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
    hint.textContent = "Commands: " + (isOwner(me) ? "settimer, mod, unmod, " : "") +
        "ban, create forum, delete forum, restrict, unrestrict";

    form.addEventListener("submit", function (e) {
        e.preventDefault();
        var line = input.value.trim();
        if (!line) return;
        input.value = "";
        var result = runCommand(line, me, forum);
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

// ---------------------------------------------------------------- countdown in the corner

function startFlushTimer() {
    var box = document.createElement("div");
    box.id = "flushtimer";
    document.body.appendChild(box);

    function tick() {
        if (ensureFlushed()) {
            document.dispatchEvent(new Event("garcom:flush"));
        }
        var s = getSettings();
        var next = typeof s.nextFlush === "number" ? s.nextFlush : nextOccurrence(s.hour, s.minute, Date.now());
        box.textContent = "Site flush in " + formatCountdown(next - Date.now());
        box.title = "Every day at " + pad(s.hour) + ":" + pad(s.minute) +
            " Pacific time, all posts, all groups and all regular accounts are deleted. Mods and olsen stay.";
    }

    tick();
    setInterval(tick, 1000);
}

ensureFlushed();

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startFlushTimer);
} else {
    startFlushTimer();
}
