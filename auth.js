var SUPABASE_URL = "https://bspzlzxzkciitmjfoepd.supabase.co";
var SUPABASE_KEY = "sb_publishable_gwWNMPVRQGrW56urN9LQCg_unkyR2b0";

var sb = null;
try {
    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
} catch (e) {
    sb = null;
}

var STATE = null;
var STATE_PROMISE = null;
var SERVER_OFFSET = 0;

var NO_CONNECTION = "Couldn't reach the server. Check your connection and try again.";

function emptyState(error) {
    return { me: null, forums: [], groups: [], settings: null, error: error || "" };
}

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

function getCurrentUser() {
    return STATE && STATE.me ? STATE.me.username : null;
}

function getMe() {
    return STATE && STATE.me ? STATE.me : null;
}

function authMessage(error) {
    var text = String((error && error.message) || "");
    if (/already registered|already been registered/i.test(text)) return "that email already got a account associated with it";
    if (/invalid login/i.test(text)) return "wrong email or password";
    if (/password/i.test(text) && /(6|8|short|weak|least)/i.test(text)) return "that password is too short or too weak boy";
    if (/valid email|email_address_invalid|invalid.*email/i.test(text)) return "that email address aint real, so maybe do another one";
    if (/rate limit|too many/i.test(text)) return "too many requests try again in a minute";
    if (/confirm/i.test(text)) return "check the inbox of that email #confirmdat";
    if (/fetch|network/i.test(text)) return NO_CONNECTION;
    return "something aint right, try again soon yh";
}

async function signUp(username, email, password) {
    if (!sb) return { ok: false, error: NO_CONNECTION };
    username = String(username || "").trim();
    email = String(email || "").trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
        return { ok: false, error: "usernames can only have 3-20 characters on here (only letters, numbers and underscores)" };
    }
    try {
        var free = await sb.rpc("username_available", { p_username: username });
        if (free.error) return { ok: false, error: NO_CONNECTION };
        if (!free.data) return { ok: false, error: "that username isnt available rn" };
        var res = await sb.auth.signUp({
            email: email,
            password: password,
            options: { data: { username: username } }
        });
        if (res.error) return { ok: false, error: authMessage(res.error) };
        if (!res.data.session) {
            return { ok: false, error: "go on your email inbox and confirm, then come back and log in like a good pup" };
        }
        await loadState(true);
        return { ok: true };
    } catch (e) {
        return { ok: false, error: NO_CONNECTION };
    }
}

async function logIn(email, password) {
    if (!sb) return { ok: false, error: NO_CONNECTION };
    try {
        var res = await sb.auth.signInWithPassword({ email: String(email || "").trim(), password: password });
        if (res.error) return { ok: false, error: authMessage(res.error) };
        await loadState(true);
        if (!getCurrentUser()) {
            await sb.auth.signOut({ scope: "local" });
            return { ok: false, error: "your account isnt real no more" };
        }
        return { ok: true };
    } catch (e) {
        return { ok: false, error: NO_CONNECTION };
    }
}

async function signOut() {
    try {
        if (sb) await sb.auth.signOut();
    } catch (e) { }
    await loadState(true);
}
