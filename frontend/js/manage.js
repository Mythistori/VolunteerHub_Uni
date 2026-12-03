// Organizer and Admin management page.
// Uses simple API helpers from api.js: apiGet, apiSend, getCurrentUser, withButtonDisabled.

const manageStatus = document.getElementById("manage-status");
const manageContent = document.getElementById("manage-content");
const adminStatsSection = document.getElementById("admin-stats");

const eventSelect = document.getElementById("manage-event-select");
const deleteEventBtn = document.getElementById("delete-event-btn");
const selectedEventPanel = document.getElementById("selected-event-panel");
const eventManageMsg = document.getElementById("event-manage-msg");

const shiftsBody = document.getElementById("manage-shifts-body");
const appsBody = document.getElementById("manage-apps-body");

const addShiftForm = document.getElementById("add-shift-form");
const shiftFormStatus = document.getElementById("shift-form-status");

const createEventForm = document.getElementById("create-event-form");
const createEventStatus = document.getElementById("create-event-status");

let currentUser = null;
let myEvents = [];

/* ---------- Page setup ---------- */

async function initManagePage() {
    const hadToken = Boolean(getToken());
    currentUser = await getCurrentUser();

    if (!currentUser) {
        location.replace(loginUrl() + (hadToken ? "&expired=1" : ""));
        return;
    }

    if (currentUser.role !== "organizer" && currentUser.role !== "admin") {
        manageStatus.textContent = "Access denied: only organizers and admins can open this page.";
        return;
    }

    document.getElementById("manage-heading").textContent =
        currentUser.role === "admin" ? "Admin & Event Management" : "Organizer Panel";

    try {
        if (currentUser.role === "admin") {
            await loadAdminStats();
        }
        await loadMyEvents();
        manageStatus.hidden = true;
        manageContent.hidden = false;
    } catch (error) {
        manageStatus.textContent = error.message;
    }
}

async function loadAdminStats() {
    const stats = await apiGet("/admin/dashboard");
    document.getElementById("admin-events").textContent = stats.active_events;
    document.getElementById("admin-pending").textContent = stats.pending_applications;
    document.getElementById("admin-volunteers").textContent = stats.active_volunteers;
    document.getElementById("admin-hours").textContent = stats.total_hours_logged;
    adminStatsSection.hidden = false;
}

/* ---------- Events ---------- */

async function loadMyEvents(keepSelectedId) {
    myEvents = await apiGet("/me/events");
    eventSelect.replaceChildren();

    if (myEvents.length === 0) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "No events yet — create one below";
        eventSelect.appendChild(option);
        deleteEventBtn.disabled = true;
        selectedEventPanel.hidden = true;
        return;
    }

    deleteEventBtn.disabled = false;
    myEvents.forEach((ev) => {
        const option = document.createElement("option");
        option.value = String(ev.id);
        option.textContent = ev.title + " (" + ev.date + ")";
        eventSelect.appendChild(option);
    });

    if (keepSelectedId && myEvents.some((e) => String(e.id) === String(keepSelectedId))) {
        eventSelect.value = String(keepSelectedId);
    }

    await loadSelectedEventDetails();
}

async function loadSelectedEventDetails() {
    const eventId = Number(eventSelect.value);
    if (!eventId) {
        selectedEventPanel.hidden = true;
        return;
    }

    const [shifts, registrations] = await Promise.all([
        apiGet("/shifts?event_id=" + eventId),
        apiGet("/registrations?event_id=" + eventId)
    ]);

    renderShiftsTable(shifts);
    renderApplicationsTable(registrations);
    selectedEventPanel.hidden = false;
}

eventSelect.addEventListener("change", () => {
    eventManageMsg.textContent = "";
    loadSelectedEventDetails();
});

deleteEventBtn.addEventListener("click", async () => {
    const eventId = Number(eventSelect.value);
    if (!eventId) return;
    if (!confirm("Delete this event and all its shifts and applications?")) return;

    await withButtonDisabled(deleteEventBtn, async () => {
        try {
            await apiSend("DELETE", "/events/" + eventId);
            eventManageMsg.textContent = "Event deleted.";
            eventManageMsg.className = "form-status success";
            if (currentUser.role === "admin") await loadAdminStats();
            await loadMyEvents();
        } catch (error) {
            eventManageMsg.textContent = error.message;
            eventManageMsg.className = "form-status error";
        }
    });
});

createEventForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = createEventForm.querySelector("button[type=submit]");
    const data = new FormData(createEventForm);
    const date = data.get("date");

    await withButtonDisabled(button, async () => {
        try {
            const created = await apiSend("POST", "/events", {
                title: data.get("title").trim(),
                category: data.get("category"),
                location: data.get("location").trim(),
                start_date: date,
                end_date: date,
                capacity: Number(data.get("capacity")),
                points: Number(data.get("points")),
                description: data.get("description").trim()
            });
            createEventForm.reset();
            createEventStatus.textContent = "Event created: " + created.title;
            createEventStatus.className = "form-status success";
            if (currentUser.role === "admin") await loadAdminStats();
            await loadMyEvents(created.id);
        } catch (error) {
            createEventStatus.textContent = error.message;
            createEventStatus.className = "form-status error";
        }
    });
});

/* ---------- Shifts ---------- */

function renderShiftsTable(shifts) {
    shiftsBody.replaceChildren();

    if (shifts.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.className = "muted";
        cell.textContent = "No shifts yet for this event.";
        row.appendChild(cell);
        shiftsBody.appendChild(row);
        return;
    }

    shifts.forEach((shift) => {
        const row = document.createElement("tr");

        const roleCell = document.createElement("td");
        roleCell.textContent = shift.role;

        const startCell = document.createElement("td");
        startCell.textContent = formatDate(shift.start_time, "short") + " " + formatTime(shift.start_time);

        const endCell = document.createElement("td");
        endCell.textContent = formatTime(shift.end_time);

        const capCell = document.createElement("td");
        capCell.textContent = shift.places_left + " / " + shift.capacity + " left";

        const actionCell = document.createElement("td");
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-danger btn-small";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", () => deleteShift(shift.id, delBtn));
        actionCell.appendChild(delBtn);

        row.append(roleCell, startCell, endCell, capCell, actionCell);
        shiftsBody.appendChild(row);
    });
}

async function deleteShift(shiftId, button) {
    if (!confirm("Delete this shift?")) return;
    await withButtonDisabled(button, async () => {
        try {
            await apiSend("DELETE", "/events/shifts/" + shiftId);
            if (currentUser.role === "admin") await loadAdminStats();
            await loadSelectedEventDetails();
        } catch (error) {
            shiftFormStatus.textContent = error.message;
            shiftFormStatus.className = "form-status error";
        }
    });
}

addShiftForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const eventId = Number(eventSelect.value);
    if (!eventId) return;

    const button = addShiftForm.querySelector("button[type=submit]");
    const data = new FormData(addShiftForm);

    await withButtonDisabled(button, async () => {
        try {
            await apiSend("POST", "/events/" + eventId + "/shifts", {
                title: data.get("title").trim(),
                start_time: data.get("start_time"),
                end_time: data.get("end_time"),
                capacity: Number(data.get("capacity"))
            });
            addShiftForm.reset();
            shiftFormStatus.textContent = "Shift added!";
            shiftFormStatus.className = "form-status success";
            if (currentUser.role === "admin") await loadAdminStats();
            await loadSelectedEventDetails();
        } catch (error) {
            shiftFormStatus.textContent = error.message;
            shiftFormStatus.className = "form-status error";
        }
    });
});

/* ---------- Applications & Attendance ---------- */

function renderApplicationsTable(registrations) {
    appsBody.replaceChildren();

    if (registrations.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.className = "muted";
        cell.textContent = "No applications or participants for this event yet.";
        row.appendChild(cell);
        appsBody.appendChild(row);
        return;
    }

    registrations.forEach((app) => {
        const row = document.createElement("tr");

        const studentCell = document.createElement("td");
        const nameStrong = document.createElement("strong");
        nameStrong.textContent = app.full_name;
        const emailText = document.createElement("div");
        emailText.className = "muted";
        emailText.textContent = app.email;
        studentCell.append(nameStrong, emailText);

        const typeCell = document.createElement("td");
        typeCell.textContent = app.shift_id ? "Volunteer: " + (app.shift_role || "Shift") : "Participant";

        const msgCell = document.createElement("td");
        msgCell.textContent = app.message || "—";

        const statusCell = document.createElement("td");
        const shownStatus = app.checked_in === 1 ? "Completed" : app.status;
        const badge = document.createElement("span");
        badge.className = "status-badge status-" + shownStatus.toLowerCase();
        badge.textContent = shownStatus;
        statusCell.appendChild(badge);

        const actionCell = document.createElement("td");
        const group = document.createElement("div");
        group.className = "action-group";

        if (app.application_id && app.status === "Pending") {
            const approveBtn = document.createElement("button");
            approveBtn.type = "button";
            approveBtn.className = "btn-success btn-small";
            approveBtn.textContent = "Approve";
            approveBtn.addEventListener("click", () => reviewApplication(app.application_id, "approved", approveBtn));

            const rejectBtn = document.createElement("button");
            rejectBtn.type = "button";
            rejectBtn.className = "btn-danger btn-small";
            rejectBtn.textContent = "Reject";
            rejectBtn.addEventListener("click", () => reviewApplication(app.application_id, "rejected", rejectBtn));

            group.append(approveBtn, rejectBtn);
        } else if (app.application_id && app.status === "Accepted" && app.checked_in !== 1) {
            const defaultHours = app.start_time && app.end_time ? shiftHours(app) : 2;
            const hoursInput = document.createElement("input");
            hoursInput.type = "number";
            hoursInput.className = "hours-input";
            hoursInput.min = "0.5";
            hoursInput.max = "24";
            hoursInput.step = "0.5";
            hoursInput.value = String(defaultHours);
            hoursInput.setAttribute("aria-label", "Hours worked");

            const checkInBtn = document.createElement("button");
            checkInBtn.type = "button";
            checkInBtn.className = "btn-small";
            checkInBtn.textContent = "Record hours";
            checkInBtn.addEventListener("click", () =>
                recordAttendance(app.application_id, Number(hoursInput.value), checkInBtn)
            );

            group.append(hoursInput, checkInBtn);
        } else if (app.checked_in === 1) {
            const doneInfo = document.createElement("span");
            doneInfo.className = "points";
            doneInfo.textContent = app.hours_logged + " h · +" + app.points_awarded + " pts";
            group.appendChild(doneInfo);
        } else {
            group.textContent = "—";
        }

        actionCell.appendChild(group);
        row.append(studentCell, typeCell, msgCell, statusCell, actionCell);
        appsBody.appendChild(row);
    });
}

async function reviewApplication(applicationId, status, button) {
    await withButtonDisabled(button, async () => {
        try {
            await apiSend("PATCH", "/applications/" + applicationId + "/review", { status });
            if (currentUser.role === "admin") await loadAdminStats();
            await loadSelectedEventDetails();
        } catch (error) {
            eventManageMsg.textContent = error.message;
            eventManageMsg.className = "form-status error";
        }
    });
}

async function recordAttendance(applicationId, hours, button) {
    await withButtonDisabled(button, async () => {
        try {
            await apiSend("POST", "/applications/" + applicationId + "/attendance", {
                checked_in: true,
                hours_logged: hours
            });
            if (currentUser.role === "admin") await loadAdminStats();
            await loadSelectedEventDetails();
        } catch (error) {
            eventManageMsg.textContent = error.message;
            eventManageMsg.className = "form-status error";
        }
    });
}

initManagePage();
