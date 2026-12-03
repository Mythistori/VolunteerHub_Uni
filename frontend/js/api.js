// Shared code for every page: API requests, login session, formatting, navigation.
// Loaded first on each page, before the page's own script.

/* ---------- API base URL (Lecture 13, slide 8) ---------- */
// When the backend serves the site, requests go to the same address.
// When the page is opened with Live Server or as a file, they go to the backend on port 3000.
const API_URL = location.protocol === "file:" || location.port === "5500"
    ? "http://localhost:3000"
    : "";

/* ---------- Session ---------- */
// The token is kept in sessionStorage: it survives a page reload but is
// removed when the tab is closed. Any XSS could read it, which is why all
// data is rendered with textContent (Lecture 13, slides 12 and 19).
const TOKEN_KEY = "vh_access_token";

function getToken() {
    try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
}

function setToken(token) {
    try { sessionStorage.setItem(TOKEN_KEY, token); } catch { /* storage unavailable */ }
}

function clearToken() {
    try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ }
    currentUserPromise = null;
}

// Expired or invalid session (Lecture 13, slide 21)
function handleExpiredSession() {
    clearToken();
    try { sessionStorage.setItem("vh_session_ended", "1"); } catch { /* storage unavailable */ }
}

/* ---------- Request helper (Lecture 13, slide 10) ---------- */
// One function keeps the base URL, headers, token and 401 handling the same everywhere.
async function apiFetch(path, options = {}) {
    const headers = new Headers(options.headers);
    if (options.body !== undefined) headers.set("Content-Type", "application/json");

    const token = getToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);

    let response;
    try {
        response = await fetch(`${API_URL}${path}`, { ...options, headers });
    } catch {
        // fetch rejects only when the server cannot be reached at all
        throw new Error("Cannot reach the server. Is the backend running? (npm start)");
    }

    if (response.status === 401 && token) handleExpiredSession();
    return response;
}

// Turns an error response into a readable message (Lecture 13, slide 26)
async function buildApiError(response) {
    let data = null;
    try { data = await response.json(); } catch { /* no JSON body */ }

    if (Array.isArray(data?.detail)) {
        return new Error(data.detail.map((item) => item.msg).join(" "));
    }
    return new Error(data?.detail ?? data?.error ?? `Request failed: ${response.status}`);
}

// GET that returns parsed JSON or throws a readable error
async function apiGet(path) {
    const response = await apiFetch(path);
    if (!response.ok) throw await buildApiError(response);
    return response.json();
}

// POST / PATCH with a JSON body
async function apiSend(method, path, body) {
    const response = await apiFetch(path, { method, body: JSON.stringify(body) });
    if (!response.ok) throw await buildApiError(response);
    return response.status === 204 ? null : response.json();
}

/* ---------- Current user ---------- */
let currentUserPromise = null;

// The logged-in user, or null. Asked from the server once per page.
function getCurrentUser() {
    if (!getToken()) return Promise.resolve(null);
    if (!currentUserPromise) {
        currentUserPromise = apiFetch("/auth/me")
            .then((response) => (response.ok ? response.json() : null))
            .catch(() => null);
    }
    return currentUserPromise;
}

function logout() {
    clearToken();
    location.href = "index.html";
}

// Link to the login page that returns here afterwards
function loginUrl() {
    const here = location.pathname.split("/").pop() + location.search;
    return "login.html?next=" + encodeURIComponent(here || "index.html");
}

/* ---------- Navigation: "Log in" or "Name · Log out" ---------- */
async function renderAuthNav() {
    const slot = document.getElementById("nav-auth");
    if (!slot) return;

    const user = await getCurrentUser();
    slot.innerHTML = "";

    if (!user) {
        const link = document.createElement("a");
        link.href = loginUrl();
        link.textContent = "Log in";
        slot.appendChild(link);
    } else {
        if (user.role === "organizer" || user.role === "admin") {
            const manageLink = document.createElement("a");
            manageLink.href = "manage.html";
            manageLink.textContent = user.role === "admin" ? "Admin panel" : "Manage events";
            slot.appendChild(manageLink);
        }

        const name = document.createElement("a");
        name.href = "profile.html";
        name.textContent = user.name;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "nav-logout";
        button.textContent = "Log out";
        button.addEventListener("click", logout);

        slot.append(name, button);
    }

    showSessionEndedNotice();
}

function showSessionEndedNotice() {
    let ended = false;
    try {
        ended = sessionStorage.getItem("vh_session_ended") === "1";
        sessionStorage.removeItem("vh_session_ended");
    } catch { /* storage unavailable */ }
    if (!ended) return;

    const notice = document.createElement("p");
    notice.className = "notice";
    notice.setAttribute("role", "status");
    notice.textContent = "Your session has ended. Please log in again.";
    document.querySelector("main")?.prepend(notice);
}

/* ---------- Formatting ---------- */
// Local YYYY-MM-DD date (avoids UTC 5-hour shift in Almaty)
function getTodayDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function formatDate(isoDate, month = "long") {
    const date = new Date(isoDate);
    if (isNaN(date)) return "To be announced";
    return date.toLocaleDateString("en-GB", { day: "numeric", month, year: "numeric" });
}

function formatTime(isoDateTime) {
    return new Date(isoDateTime).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function shiftHours(shift) {
    const ms = new Date(shift.end_time) - new Date(shift.start_time);
    return Math.round((ms / 3600000) * 10) / 10;
}

/* ---------- Form helper: no double submit (Lecture 13, slide 27) ---------- */
async function withButtonDisabled(button, action) {
    button.disabled = true;
    try {
        return await action();
    } finally {
        button.disabled = false;
    }
}

renderAuthNav();
