// Site-wide helpers: saved posts, likes, the daily 12 AM flush, and the
// countdown in the corner. Every page loads this file.
//
// DEMO ONLY: posts live in this browser's localStorage, so the flush happens
// per browser, the next time a page is open (or already open) after midnight.
// A real site-wide flush needs a server job. Swap the read/write helpers for
// server calls later; the pages only use loadPosts, addPost and likePost.

var POSTS_KEY = "garcom_posts";

// Posts are wiped at 12 AM in this time zone. "America/Los_Angeles" is PST in
// winter and PDT in summer. For a fixed PST all year, this needs a different approach.
var FLUSH_TIMEZONE = "America/Los_Angeles";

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

// "2026-12-18": the calendar day it currently is in Pacific time.
function pacificDay(ms) {
    var p = pacificParts(ms);
    return p.year + "-" + p.month + "-" + p.day;
}

function secondsSincePacificMidnight(ms) {
    var p = pacificParts(ms);
    return Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second);
}

// The moment (in ms) of the next 12 AM Pacific.
function nextFlushTime(now) {
    now = Math.floor(now / 1000) * 1000;
    var t = now + (86400 - secondsSincePacificMidnight(now)) * 1000;
    // Days with a clock change are 23 or 25 hours long, so nudge onto the real midnight.
    var s = secondsSincePacificMidnight(t);
    if (s > 43200) {
        t += (86400 - s) * 1000;
    } else {
        t -= s * 1000;
    }
    return t;
}

function readPosts() {
    try {
        return JSON.parse(localStorage.getItem(POSTS_KEY)) || [];
    } catch (e) {
        return [];
    }
}

function writePosts(posts) {
    try {
        localStorage.setItem(POSTS_KEY, JSON.stringify(posts));
        return true;
    } catch (e) {
        return false;
    }
}

// Deletes every post made before today's 12 AM Pacific, and returns what's left.
function purgeOldPosts() {
    var today = pacificDay(Date.now());
    var posts = readPosts();
    var kept = posts.filter(function (post) {
        var made = Date.parse(post.createdAt);
        return !isNaN(made) && pacificDay(made) === today;
    });
    if (kept.length !== posts.length) {
        writePosts(kept);
    }
    return kept;
}

function loadPosts() {
    return purgeOldPosts();
}

// post = { author, title, body, groups }. Returns true if it was saved.
function addPost(post) {
    var posts = purgeOldPosts();
    posts.push({
        id: Date.now() + "-" + Math.random().toString(36).slice(2, 8),
        author: post.author,
        title: post.title,
        body: post.body,
        groups: post.groups,
        likes: [],
        createdAt: new Date().toISOString()
    });
    return writePosts(posts);
}

// A like is permanent: there is deliberately no function that removes one.
// Returns true if the like was added, false if it was already there or the post is gone.
function likePost(id, username) {
    if (!username) return false;
    var posts = purgeOldPosts();
    var post = posts.find(function (p) { return p.id === id; });
    if (!post) return false;
    post.likes = post.likes || [];
    var already = post.likes.some(function (name) {
        return name.toLowerCase() === username.toLowerCase();
    });
    if (already) return false;
    post.likes.push(username);
    return writePosts(posts);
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

function startFlushTimer() {
    var box = document.createElement("div");
    box.id = "flushtimer";
    box.title = "Every post is deleted at 12 AM Pacific time";
    document.body.appendChild(box);

    var day = pacificDay(Date.now());

    function tick() {
        var now = Date.now();
        if (pacificDay(now) !== day) {
            // midnight passed while the page was open
            day = pacificDay(now);
            purgeOldPosts();
            document.dispatchEvent(new Event("garcom:flush"));
        }
        box.textContent = "Posts flush in " + formatCountdown(nextFlushTime(now) - now);
    }

    tick();
    setInterval(tick, 1000);
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startFlushTimer);
} else {
    startFlushTimer();
}
