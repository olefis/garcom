// Show either the Log in / Sign up buttons or "Signed in as <name>" + Sign out.
function renderAuth() {
    var user = getCurrentUser();
    document.getElementById("loggedout").hidden = !!user;
    document.getElementById("loggedin").hidden = !user;
    if (user) {
        document.getElementById("currentuser").textContent = user;
    }
}

document.getElementById("signout").addEventListener("click", function () {
    signOut();
    renderAuth();
});

renderAuth();
