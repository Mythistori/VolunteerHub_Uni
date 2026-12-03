// Login and registration (Lecture 13, slides 17 and 18).
// Uses apiFetch, buildApiError, setToken and withButtonDisabled from api.js.

const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const tabLogin = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");
const authStatus = document.getElementById("auth-status");

// Where to go after login. Only our own pages are allowed, so a link
// like login.html?next=https://evil.example can't send users to another site.
function nextPage(user) {
    const next = new URLSearchParams(location.search).get("next") || "";
    if (/^[a-z_]+\.html(\?id=\d+)?(#[a-z-]+)?$/i.test(next) && next !== "login.html") {
        return next;
    }
    if (user && (user.role === "organizer" || user.role === "admin")) {
        return "manage.html";
    }
    return "profile.html";
}

function showStatus(text, type) {
    authStatus.textContent = text;
    authStatus.className = "form-status " + type;
}

function showTab(name) {
    const isLogin = name === "login";
    loginForm.hidden = !isLogin;
    registerForm.hidden = isLogin;
    tabLogin.classList.toggle("active", isLogin);
    tabRegister.classList.toggle("active", !isLogin);
    tabLogin.setAttribute("aria-selected", String(isLogin));
    tabRegister.setAttribute("aria-selected", String(!isLogin));
    showStatus("", "");
}

tabLogin.addEventListener("click", () => showTab("login"));
tabRegister.addEventListener("click", () => showTab("register"));

// Browser validation gives fast feedback; the server validates again (Lecture 13, slide 25)
function checkForm(form) {
    if (form.checkValidity()) return true;
    const invalid = form.querySelector(":invalid");
    showStatus(invalid.validationMessage, "error");
    invalid.focus();
    return false;
}

async function login(email, password) {
    const response = await apiFetch("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password })
    });
    if (!response.ok) throw await buildApiError(response);

    const data = await response.json();
    setToken(data.access_token);
}

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!checkForm(loginForm)) return;

    const data = new FormData(loginForm);
    await withButtonDisabled(loginForm.querySelector("button[type=submit]"), async () => {
        try {
            await login(data.get("email").trim(), data.get("password"));
            const user = await getCurrentUser();
            location.href = nextPage(user);
        } catch (error) {
            showStatus(error.message, "error");
        }
    });
});

registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!checkForm(registerForm)) return;

    const data = new FormData(registerForm);
    const email = data.get("email").trim();
    const password = data.get("password");

    await withButtonDisabled(registerForm.querySelector("button[type=submit]"), async () => {
        try {
            const response = await apiFetch("/auth/register", {
                method: "POST",
                body: JSON.stringify({ name: data.get("name").trim(), email, password })
            });
            if (!response.ok) throw await buildApiError(response);

            // Log in right away with the new account
            await login(email, password);
            const user = await getCurrentUser();
            location.href = nextPage(user);
        } catch (error) {
            showStatus(error.message, "error");
        }
    });
});

// Came here because the token expired (Lecture 13, slide 21)
if (new URLSearchParams(location.search).get("expired") === "1") {
    showStatus("Your session has ended. Please log in again.", "error");
}

// Already logged in? Go straight on.
getCurrentUser().then((user) => {
    if (user) location.replace(nextPage(user));
});
