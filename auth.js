// Accounts and sign-in, handled by Supabase. Needs the supabase-js <script> tag
// (see the top of every page) to be loaded before this file.
//
// The URL and the publishable key below are SAFE to be public: they only let a
// browser call the functions that setup.sql allows, and every one of them checks
// who is asking. NEVER put the "secret" or "service_role" key in any file here.

var SUPABASE_URL = "https://bspzlzxzkciitmjfoepd.supabase.co";
var SUPABASE_KEY = "sb_publishable_gwWNMPVRQGrW56urN9LQCg_unkyR2b0";

var sb = null;
try {
    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
} catch (e) {
    sb = null; // the supabase-js script didn't load (offline?)
}

// What the server last told us: who is signed in, the forums, your groups, the flush time.
var STATE = null;
var STATE_PROMISE = null;
var SERVER_OFFSET = 0; // server clock minus this device's clock, in ms

var NO_CONNECTION = "Couldn't reach the server. Check your connection and try again.";

function emptyState(error) {
    return { me: null, forums: [], groups: [], settings: null, error: error || "" };
}

// Fetches who you are and the shared lists. Pages call this once at the start;
// pass true to fetch again (after a post, a command, joining a group...).
// It never throws: on a problem, STATE.error says what went wrong.
function loadState(force) {
    if (STATE_PROMISE && !force) return STATE_PROMISE;
    STATE_PROMISE = (async function () {
        if (!sb) {
            STATE = emptyState(NO_CONNECTION);
            return STATE;
        }
        try {
            var res = await sb.rpc("get_state");
            if (res.error || !res.data) throw new Error("state");
            STATE = res.data;
            STATE.error = "";
            SERVER_OFFSET = Date.parse(STATE.now) - Date.now();
            // A session whose account is gone (deleted by the daily flush) is signed out.
            if (!STATE.me) {
                var session = (await sb.auth.getSession()).data.session;
                if (session) await sb.auth.signOut({ scope: "local" });
            }
        } catch (e) {
            STATE = emptyState(NO_CONNECTION);
        }
        return STATE;
    })();
    return STATE_PROMISE;
}

// The signed-in username, or null. Call loadState() first.
function getCurrentUser() {
    return STATE && STATE.me ? STATE.me.username : null;
}

function getMe() {
    return STATE && STATE.me ? STATE.me : null;
}

function authMessage(error) {
    var text = String((error && error.message) || "");
    if (/already registered|already been registered/i.test(text)) return "That email already has an account.";
    if (/invalid login/i.test(text)) return "Wrong email or password.";
    if (/password/i.test(text) && /(6|8|short|weak|least)/i.test(text)) return "That password is too short or too weak.";
    if (/valid email|email_address_invalid|invalid.*email/i.test(text)) return "That email address isn't accepted. Use a real one.";
    if (/rate limit|too many/i.test(text)) return "Too many tries. Wait a bit and try again.";
    if (/confirm/i.test(text)) return "Confirm your email first (check your inbox).";
    if (/fetch|network/i.test(text)) return NO_CONNECTION;
    return "Something went wrong. Try again.";
}

// Returns { ok: true } or { ok: false, error: "..." }
async function signUp(username, email, password) {
    if (!sb) return { ok: false, error: NO_CONNECTION };
    username = String(username || "").trim();
    email = String(email || "").trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
        return { ok: false, error: "Usernames are 3 to 20 characters: letters, numbers and _ only." };
    }
    try {
        var free = await sb.rpc("username_available", { p_username: username });
        if (free.error) return { ok: false, error: NO_CONNECTION };
        if (!free.data) return { ok: false, error: "That username is taken or reserved." };
        var res = await sb.auth.signUp({
            email: email,
            password: password,
            options: { data: { username: username } }
        });
        if (res.error) return { ok: false, error: authMessage(res.error) };
        if (!res.data.session) {
            // "Confirm email" is switched on in Supabase, so there is no session until they click the link
            return { ok: false, error: "Account created. Confirm your email (check your inbox), then log in." };
        }
        await loadState(true);
        return { ok: true };
    } catch (e) {
        return { ok: false, error: NO_CONNECTION };
    }
}

// Returns { ok: true } or { ok: false, error: "..." }
async function logIn(email, password) {
    if (!sb) return { ok: false, error: NO_CONNECTION };
    try {
        var res = await sb.auth.signInWithPassword({ email: String(email || "").trim(), password: password });
        if (res.error) return { ok: false, error: authMessage(res.error) };
        await loadState(true);
        if (!getCurrentUser()) {
            await sb.auth.signOut({ scope: "local" });
            return { ok: false, error: "That account no longer exists. Sign up again." };
        }
        return { ok: true };
    } catch (e) {
        return { ok: false, error: NO_CONNECTION };
    }
}

async function signOut() {
    try {
        if (sb) await sb.auth.signOut();
    } catch (e) { /* signing out locally is enough */ }
    await loadState(true);
}
