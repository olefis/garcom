// Show either the Log in / Sign up buttons or "Signed in as <name>" + Sign out.
// Needs loadState() (auth.js) to have finished, so it only draws once the server has answered.
function renderAuth() {
    var user = getCurrentUser();
    document.getElementById("loggedout").hidden = !!user;
    document.getElementById("loggedin").hidden = !user;
    if (user) {
        document.getElementById("currentuser").textContent = user;
    }
}

document.getElementById("signout").addEventListener("click", async function () {
    await signOut();
    renderAuth();
    document.dispatchEvent(new Event("garcom:auth")); // the home page redraws its lists and terminal
});

// until the server answers, show neither set of buttons
document.getElementById("loggedout").hidden = true;
loadState().then(renderAuth);
