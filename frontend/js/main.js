// Main page: event cards with search and filters, participant registration.
// Uses apiGet, apiSend, getCurrentUser and formatDate from api.js.

const eventsList = document.getElementById("events-list");
const eventsStatus = document.getElementById("events-status");
const searchInput = document.getElementById("event-search");
const categoryFilters = document.getElementById("category-filters");

const registrationForm = document.getElementById("registration-form");
const registrationStatus = document.getElementById("registration-status");
const eventSelect = document.getElementById("event");
const volunteeringBody = document.getElementById("volunteering-body");

let allEvents = [];
let activeCategory = "All";

/* ---------- Events: loading, empty, error, success (Lecture 13, slide 13) ---------- */

async function loadEvents() {
    eventsStatus.textContent = "Loading events...";

    try {
        const today = getTodayDate();
        const [events, shifts] = await Promise.all([
            apiGet("/events"),
            apiGet("/shifts")
        ]);

        // Only upcoming events are shown on the main page
        allEvents = events.filter((event) => event.date >= today);

        renderCategoryButtons();
        renderEvents();
        renderVolunteeringTable(shifts);
        fillEventSelect();
    } catch (error) {
        eventsStatus.textContent = error.message;
        console.error(error);
    }
}

function renderVolunteeringTable(shifts) {
    if (!volunteeringBody) return;
    volunteeringBody.replaceChildren();

    const eventMap = new Map(allEvents.map((e) => [e.id, e]));
    const upcomingShifts = shifts.filter((s) => eventMap.has(s.event_id));

    if (upcomingShifts.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 4;
        cell.className = "muted";
        cell.textContent = "No upcoming volunteer shifts right now.";
        row.appendChild(cell);
        volunteeringBody.appendChild(row);
        return;
    }

    upcomingShifts.forEach((shift) => {
        const ev = eventMap.get(shift.event_id);
        const row = document.createElement("tr");

        const eventCell = document.createElement("th");
        eventCell.scope = "row";
        const link = document.createElement("a");
        link.href = "events.html?id=" + ev.id;
        link.textContent = ev.title;
        eventCell.appendChild(link);

        const roleCell = document.createElement("td");
        roleCell.textContent = shift.role;

        const timeCell = document.createElement("td");
        timeCell.textContent = formatDate(shift.start_time, "short") + ", " +
            formatTime(shift.start_time) + "–" + formatTime(shift.end_time);

        const placesCell = document.createElement("td");
        placesCell.textContent = shift.places_left > 0
            ? shift.places_left + " of " + shift.capacity + " left"
            : "Full";

        row.append(eventCell, roleCell, timeCell, placesCell);
        volunteeringBody.appendChild(row);
    });
}

// textContent is used instead of innerHTML so data from the server
// can't inject HTML into the page (Lecture 13, slide 12)
function createEventCard(event) {
    const card = document.createElement("article");
    card.className = "event-card";
    card.id = "event-" + event.id;

    const cover = document.createElement("div");
    cover.className = "event-cover category-" + event.category.toLowerCase();
    if (event.image) {
        const img = document.createElement("img");
        img.src = event.image;
        img.alt = event.title;
        cover.appendChild(img);
    } else {
        cover.textContent = event.category;
    }

    const body = document.createElement("div");
    body.className = "event-body";

    const badge = document.createElement("span");
    badge.className = "category-badge";
    badge.textContent = event.category;

    const title = document.createElement("h3");
    const titleLink = document.createElement("a");
    titleLink.href = "events.html?id=" + event.id;
    titleLink.textContent = event.title;
    title.appendChild(titleLink);

    const meta = document.createElement("ul");
    meta.className = "event-meta";
    addMetaItem(meta, "Date", formatDate(event.date));
    addMetaItem(meta, "Location", event.location);
    addMetaItem(meta, "Places", event.places_left > 0
        ? event.places_left + " of " + event.capacity + " places left"
        : "No places left");

    const description = document.createElement("p");
    description.textContent = event.description;

    const footer = document.createElement("div");
    footer.className = "event-footer";

    const points = document.createElement("span");
    points.className = "points";
    points.textContent = "+" + event.points + " Social GPA";

    const button = document.createElement("a");
    button.className = "btn";
    if (event.places_left > 0) {
        button.href = "events.html?id=" + event.id;
        button.textContent = "Details";
    } else {
        button.textContent = "Full";
        button.classList.add("btn-disabled");
        button.setAttribute("aria-disabled", "true");
    }

    footer.append(points, button);
    body.append(badge, title, meta, description, footer);
    card.append(cover, body);
    return card;
}

function addMetaItem(list, label, value) {
    const item = document.createElement("li");
    const strong = document.createElement("strong");
    strong.textContent = label + ": ";
    item.append(strong, value);
    list.appendChild(item);
}

function renderCategoryButtons() {
    categoryFilters.querySelectorAll(".filter-btn:not([data-category='All'])").forEach((b) => b.remove());

    const categories = [...new Set(allEvents.map((event) => event.category))];
    categories.forEach((category) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "filter-btn";
        button.dataset.category = category;
        button.textContent = category;
        categoryFilters.appendChild(button);
    });

    // Keep the chosen filter highlighted after the list is reloaded
    if (!categories.includes(activeCategory)) activeCategory = "All";
    categoryFilters.querySelectorAll(".filter-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.category === activeCategory);
    });
}

function getFilteredEvents() {
    const query = searchInput.value.trim().toLowerCase();

    return allEvents.filter((event) => {
        const matchesCategory = activeCategory === "All" || event.category === activeCategory;
        const matchesSearch =
            event.title.toLowerCase().includes(query) ||
            event.location.toLowerCase().includes(query);
        return matchesCategory && matchesSearch;
    });
}

function renderEvents() {
    const events = getFilteredEvents();

    // DocumentFragment: the page is updated once instead of once per card
    const fragment = document.createDocumentFragment();
    events.forEach((event) => fragment.appendChild(createEventCard(event)));
    eventsList.replaceChildren(fragment);

    if (allEvents.length === 0) {
        eventsStatus.textContent = "There are no upcoming events yet.";
    } else if (events.length === 0) {
        eventsStatus.textContent = "No events match your search.";
    } else {
        eventsStatus.textContent = "Showing " + events.length + " of " + allEvents.length + " events";
    }
}

function fillEventSelect() {
    eventSelect.querySelectorAll("option:not([value=''])").forEach((o) => o.remove());

    allEvents.forEach((event) => {
        const option = document.createElement("option");
        option.value = String(event.id);
        option.textContent = event.title;
        if (event.places_left <= 0) {
            option.disabled = true;
            option.textContent += " (full)";
        }
        eventSelect.appendChild(option);
    });
}

// Search waits until typing pauses, so the list is not rebuilt on every key
let searchTimer;
searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderEvents, 150);
});

categoryFilters.addEventListener("click", (event) => {
    const button = event.target.closest(".filter-btn");
    if (!button) return;

    activeCategory = button.dataset.category;
    categoryFilters.querySelectorAll(".filter-btn").forEach((btn) => {
        btn.classList.toggle("active", btn === button);
    });
    renderEvents();
});

/* ---------- Registration as a participant (logged-in users only) ---------- */

async function setupRegistration() {
    const user = await getCurrentUser();

    if (!user) {
        document.getElementById("registration-login-link").href = loginUrl();
        document.getElementById("registration-login").hidden = false;
        return;
    }

    document.getElementById("registration-user").textContent =
        "Registering as " + user.name + " (" + user.email + ")";
    registrationForm.hidden = false;
}

function showRegistrationStatus(text, type) {
    registrationStatus.textContent = text;
    registrationStatus.className = "form-status " + type;
}

registrationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = registrationForm.querySelector("button[type=submit]");
    const formData = new FormData(registrationForm);

    await withButtonDisabled(button, async () => {
        try {
            await apiSend("POST", "/registrations", {
                event_id: Number(formData.get("event")),
                participation_type: "participant",
                message: formData.get("message").trim()
            });
            registrationForm.reset();
            showRegistrationStatus("You are registered! See it in My profile.", "success");
            loadEvents(); // places changed
        } catch (error) {
            showRegistrationStatus(error.message, "error");
        }
    });
});

loadEvents();
setupRegistration();
