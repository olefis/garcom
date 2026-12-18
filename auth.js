// DEMO-ONLY auth: accounts and the signed-in session live in this browser's
// localStorage, so nothing is shared between devices and it is not secure.
// Swap these functions for real server calls once there is a backend; the
// pages only depend on signUp, logIn, signOut and getCurrentUser.

var USERS_KEY = "garcom_users";
var SESSION_KEY = "garcom_session";

function loadUsers() {
    try {
        return JSON.parse(localStorage.getItem(USERS_KEY)) || {};
    } catch (e) {
        return {};
    }
}

function saveUsers(users) {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

async function hashPassword(password, salt) {
    var data = new TextEncoder().encode(salt + password);
    var buffer = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(buffer))
        .map(function (b) { return b.toString(16).padStart(2, "0"); })
        .join("");
}

function makeSalt() {
    var bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes)
        .map(function (b) { return b.toString(16).padStart(2, "0"); })
        .join("");
}

// Returns { ok: true } or { ok: false, error: "..." }
async function signUp(username, email, password) {
    username = username.trim();
    var key = username.toLowerCase();
    // "olsen" gets the terminal, so only that exact spelling is allowed to claim it
    if (key === "olsen" && username !== "olsen") {
        return { ok: false, error: "That username is reserved." };
    }
    var users = loadUsers();
    if (users[key]) {
        return { ok: false, error: "That username is taken." };
    }
    try {
        var salt = makeSalt();
        users[key] = {
            username: username,
            email: email.trim(),
            createdAt: Date.now(),
            salt: salt,
            hash: await hashPassword(password, salt)
        };
        saveUsers(users);
    } catch (e) {
        return { ok: false, error: "Couldn't create the account in this browser (it needs https or localhost)." };
    }
    localStorage.setItem(SESSION_KEY, username);
    return { ok: true };
}

// Returns { ok: true } or { ok: false, error: "..." }
async function logIn(username, password) {
    var user = loadUsers()[username.trim().toLowerCase()];
    try {
        if (!user || (await hashPassword(password, user.salt)) !== user.hash) {
            return { ok: false, error: "Wrong username or password." };
        }
    } catch (e) {
        return { ok: false, error: "Couldn't check the password in this browser (it needs https or localhost)." };
    }
    localStorage.setItem(SESSION_KEY, user.username);
    return { ok: true };
}

function signOut() {
    localStorage.removeItem(SESSION_KEY);
}

// Returns the stored account for a username (any capitalisation), or null.
function findUser(username) {
    return loadUsers()[String(username || "").trim().toLowerCase()] || null;
}

// Returns the signed-in username, or null. If the account no longer exists
// (for example after the daily flush), the user is signed out.
function getCurrentUser() {
    var name = localStorage.getItem(SESSION_KEY);
    if (!name) return null;
    if (!findUser(name)) {
        localStorage.removeItem(SESSION_KEY);
        return null;
    }
    return name;
}
