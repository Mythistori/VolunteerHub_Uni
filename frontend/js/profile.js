// Student profile: only for logged-in users.
// Hours and points come from the server (attendance recorded by the organizer),
// so the profile always shows the same numbers as the backend.

const profileStatus = document.getElementById("profile-status");
const profileContent = document.getElementById("profile-content");
const applicationsBody = document.getElementById("applications-body");
const historyList = document.getElementById("history-list");

/* ---------- Loading ---------- */

async function loadProfile() {
    const hadToken = Boolean(getToken());
    const user = await getCurrentUser();

    // Protected page: without a valid session go to the login page
    if (!user) {
        location.replace(loginUrl() + (hadToken ? "&expired=1" : ""));
        return;
    }

    try {
        const applications = await apiGet("/me/registrations");
        renderProfile(user, applications);
        profileStatus.hidden = true;
        profileContent.hidden = false;
    } catch (error) {
        profileStatus.textContent = error.message;
        console.error(error);
    }
}

/* ---------- Rendering ---------- */

function isCompleted(application) {
    return application.checked_in === 1;
}

function displayStatus(application) {
    return isCompleted(application) ? "Completed" : application.status;
}

function renderProfile(user, applications) {
    document.getElementById("profile-name").textContent = user.name;
    document.getElementById("profile-email-text").textContent = user.email;
    document.getElementById("profile-role").textContent = user.role;
    document.getElementById("profile-avatar").textContent = user.name.trim().charAt(0).toUpperCase();

    const manageBtn = document.getElementById("manage-panel-btn");
    if (manageBtn && (user.role === "organizer" || user.role === "admin")) {
        manageBtn.hidden = false;
    }

    const completed = applications.filter(isCompleted);
    const totalHours = completed.reduce((sum, a) => sum + a.hours_logged, 0);
    const totalPoints = completed.reduce((sum, a) => sum + a.points_awarded, 0);

    document.getElementById("stat-hours").textContent = Math.round(totalHours * 10) / 10;
    document.getElementById("stat-points").textContent = totalPoints;
    document.getElementById("stat-events").textContent = completed.length;
    document.getElementById("stat-pending").textContent =
        applications.filter((a) => a.status === "Pending").length;

    renderApplications(applications);
    renderHistory(completed);
}

function renderApplications(applications) {
    applicationsBody.replaceChildren();

    if (applications.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.className = "muted";
        cell.append("You have no applications yet. ");
        const link = document.createElement("a");
        link.href = "index.html#events";
        link.textContent = "Find an event";
        cell.appendChild(link);
        row.appendChild(cell);
        applicationsBody.appendChild(row);
        return;
    }

    applications.forEach((a) => {
        const row = document.createElement("tr");
        row.dataset.registrationId = String(a.id);

        const eventCell = document.createElement("th");
        eventCell.scope = "row";
        const link = document.createElement("a");
        link.href = "events.html?id=" + a.event_id;
        link.textContent = a.event_title;
        eventCell.appendChild(link);

        const shiftCell = document.createElement("td");
        shiftCell.textContent = a.shift_id
            ? a.shift_role + ", " + formatTime(a.start_time) + "–" + formatTime(a.end_time)
            : "Participant";

        const dateCell = document.createElement("td");
        dateCell.textContent = formatDate(a.start_time || a.event_date, "short");

        const hoursCell = document.createElement("td");
        hoursCell.textContent = a.shift_id
            ? (isCompleted(a) ? a.hours_logged : shiftHours(a))
            : "—";

        const statusCell = document.createElement("td");
        const badge = document.createElement("span");
        const status = displayStatus(a);
        badge.className = "status-badge status-" + status.toLowerCase();
        badge.textContent = status;
        statusCell.appendChild(badge);

        const actionCell = document.createElement("td");
        const canCancel = a.status === "Pending" ||
            (a.status === "Confirmed" && a.event_date >= getTodayDate());
        if (canCancel) {
            const cancel = document.createElement("button");
            cancel.type = "button";
            cancel.className = "link-btn";
            cancel.textContent = "Cancel";
            cancel.addEventListener("click", () => cancelApplication(a, cancel));
            actionCell.appendChild(cancel);
        }

        row.append(eventCell, shiftCell, dateCell, hoursCell, statusCell, actionCell);
        applicationsBody.appendChild(row);
    });
}

function renderHistory(completed) {
    historyList.replaceChildren();

    if (completed.length === 0) {
        const empty = document.createElement("li");
        empty.className = "muted";
        empty.textContent = "No completed shifts yet. They appear here after the organizer records your attendance.";
        historyList.appendChild(empty);
        return;
    }

    completed.forEach((a) => {
        const item = document.createElement("li");

        const title = document.createElement("strong");
        title.textContent = a.event_title;

        const details = document.createElement("span");
        details.className = "muted";
        details.textContent = formatDate(a.start_time, "short") + " · " + a.shift_role;

        const reward = document.createElement("span");
        reward.className = "points";
        reward.textContent = a.hours_logged + " h · +" + a.points_awarded + " points";

        item.append(title, details, reward);
        historyList.appendChild(item);
    });
}

/* ---------- Cancel a pending application (DELETE, Lecture 13, slide 24) ---------- */

async function cancelApplication(application, button) {
    if (!confirm("Cancel your application for " + application.event_title + "?")) return;

    await withButtonDisabled(button, async () => {
        try {
            await apiSend("DELETE", "/registrations/" + application.id);
            await loadProfile();
        } catch (error) {
            profileStatus.hidden = false;
            profileStatus.textContent = error.message;
        }
    });
}

loadProfile();
