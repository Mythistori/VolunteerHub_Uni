// Event details page: events.html?id=1
// Uses apiGet, apiSend, getCurrentUser and the format helpers from api.js.

const eventId = Number(new URLSearchParams(window.location.search).get("id"));

const statusText = document.getElementById("event-status");
const detailsSection = document.getElementById("event-details");
const shiftsSection = document.getElementById("shifts");
const shiftList = document.getElementById("shift-list");
const applyForm = document.getElementById("apply-form");
const applyDetails = document.getElementById("apply-details");
const applyStatus = document.getElementById("apply-status");
const unavailableMsg = document.getElementById("shifts-unavailable-msg");

let currentEvent = null;
let shifts = [];
let user = null;
let myShiftStatus = new Map(); // shift_id -> status of my active application

/* ---------- Loading ---------- */

async function loadPage() {
    if (!eventId) {
        statusText.textContent = "Event not found. Go back and choose an event.";
        return;
    }

    try {
        // Requests that don't depend on each other run at the same time
        [currentEvent, shifts, user] = await Promise.all([
            apiGet("/events/" + eventId),
            apiGet("/shifts?event_id=" + eventId),
            getCurrentUser()
        ]);

        if (user) await loadMyApplications();

        renderEvent();
        renderShifts();
        setupApplyForm();
        statusText.hidden = true;
    } catch (error) {
        statusText.textContent = error.message;
        console.error(error);
    }
}

async function loadMyApplications() {
    const mine = await apiGet("/me/registrations");
    myShiftStatus = new Map(
        mine.filter((r) => r.shift_id && r.status !== "Rejected").map((r) => [r.shift_id, r.status])
    );
}

// After applying: fresh places for the event and its shifts
async function reloadShifts() {
    [currentEvent, shifts] = await Promise.all([
        apiGet("/events/" + eventId),
        apiGet("/shifts?event_id=" + eventId)
    ]);
    await loadMyApplications();
    renderPlaces();
    renderShifts();
    setupApplyForm();
}

function renderPlaces() {
    document.getElementById("event-places").textContent = currentEvent.places_left > 0
        ? currentEvent.places_left + " of " + currentEvent.capacity + " places left"
        : "No places left";
}

/* ---------- Rendering ---------- */

function renderEvent() {
    const ev = currentEvent;
    document.title = ev.title + " | Volunteer Hub";

    const cover = document.getElementById("event-cover");
    cover.classList.add("category-" + ev.category.toLowerCase());
    if (ev.image) {
        const img = document.createElement("img");
        img.src = ev.image;
        img.alt = ev.title;
        cover.appendChild(img);
    } else {
        cover.textContent = ev.category;
    }

    document.getElementById("event-category").textContent = ev.category;
    document.getElementById("event-title").textContent = ev.title;
    document.getElementById("event-date").textContent = formatDate(ev.date);
    document.getElementById("event-location").textContent = ev.location;
    renderPlaces();
    document.getElementById("event-points").textContent = "+" + ev.points + " Social GPA points";
    document.getElementById("event-description").textContent = ev.description;

    detailsSection.hidden = false;
}

function renderShifts() {
    shiftsSection.hidden = false;
    shiftList.replaceChildren();

    if (shifts.length === 0) {
        shiftList.textContent = "No volunteer shifts for this event yet.";
        applyDetails.hidden = true;
        return;
    }

    const now = new Date();

    shifts.forEach((shift) => {
        const myStatus = myShiftStatus.get(shift.id);
        const ended = new Date(shift.end_time) < now;
        const unavailable = shift.places_left <= 0 || ended || Boolean(myStatus);

        const label = document.createElement("label");
        label.className = "shift-option";
        if (unavailable) label.classList.add("shift-full");

        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "shift_id";
        radio.value = String(shift.id);
        radio.required = true;
        radio.disabled = unavailable || !user;

        const info = document.createElement("span");
        info.className = "shift-info";

        const role = document.createElement("strong");
        role.textContent = shift.role;

        const time = document.createElement("span");
        time.textContent = formatTime(shift.start_time) + " – " + formatTime(shift.end_time) +
            " (" + shiftHours(shift) + " h)";

        const places = document.createElement("span");
        places.className = "shift-places";
        if (myStatus) {
            places.textContent = "You applied · " + myStatus;
            places.classList.add("shift-mine");
        } else if (ended) {
            places.textContent = "Ended";
        } else {
            places.textContent = shift.places_left > 0
                ? shift.places_left + " of " + shift.capacity + " places left"
                : "Full";
        }

        info.append(role, time, places);
        label.append(radio, info);
        shiftList.appendChild(label);
    });
}

function hasOpenShift() {
    const now = new Date();
    return shifts.some((s) => s.places_left > 0 && new Date(s.end_time) >= now && !myShiftStatus.has(s.id));
}

function setupApplyForm() {
    if (shifts.length === 0) return;

    if (!user) {
        document.getElementById("apply-login-link").href = loginUrl();
        document.getElementById("apply-login").hidden = false;
        applyDetails.hidden = true;
        unavailableMsg.hidden = true;
        return;
    }

    if (!hasOpenShift()) {
        applyDetails.hidden = true;
        unavailableMsg.textContent = "No open shifts left for you to apply on this event.";
        unavailableMsg.hidden = false;
        return;
    }

    unavailableMsg.hidden = true;
    document.getElementById("apply-user").textContent =
        "Applying as " + user.name + " (" + user.email + ")";
    applyDetails.hidden = false;
}

/* ---------- Applying ---------- */

applyForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = applyForm.querySelector("button[type=submit]");
    const formData = new FormData(applyForm);
    const chosenShift = formData.get("shift_id");

    if (!chosenShift) {
        showStatus("Please select an available shift.", "error");
        return;
    }

    await withButtonDisabled(button, async () => {
        try {
            await apiSend("POST", "/registrations", {
                event_id: eventId,
                shift_id: Number(chosenShift),
                participation_type: "volunteer",
                message: formData.get("message").trim()
            });

            applyForm.reset();
            showStatus("Application sent! Status: Pending. You can follow it in My profile.", "success");
            await reloadShifts();
        } catch (error) {
            // The server's message: "already applied", "shift is full", "session ended"...
            showStatus(error.message, "error");
        }
    });
});

function showStatus(text, type) {
    applyStatus.textContent = text;
    applyStatus.className = "form-status " + type;
}

loadPage();
