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
    document.dispatchEvent(new Event("garcom:auth"));
});

document.getElementById("loggedout").hidden = true;
loadState().then(renderAuth);
