// API tests: npm test
// Each run uses a fresh in-memory database, so real data is never touched (Lecture 11, slide 27).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

process.env.DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-secret-that-is-long-enough-for-tests-1234567890";

const { createApp } = await import("../app.js");
const { default: db } = await import("../db.js");

let server;
let baseUrl;

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

async function api(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(baseUrl + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

async function registerAndLogin(email, role) {
  await api("/auth/register", { method: "POST", body: { name: "Test " + email, email, password: "password123" } });
  if (role) db.prepare("UPDATE users SET role = ? WHERE email = ?").run(role, email);
  const { data } = await api("/auth/login", { method: "POST", body: { email, password: "password123" } });
  return data.access_token;
}

// --- Public data ---
test("GET /events returns seeded events with places_left", async () => {
  const { status, data } = await api("/events");
  assert.equal(status, 200);
  assert.ok(data.length > 0);
  assert.equal(typeof data[0].places_left, "number");
});

test("GET /events/:id returns 404 for an unknown event", async () => {
  const { status } = await api("/events/9999");
  assert.equal(status, 404);
});

// --- Registration and login (Lecture 12) ---
test("register validates input with 422 and rejects duplicates with 409", async () => {
  const bad = await api("/auth/register", { method: "POST", body: { name: "A", email: "not-an-email", password: "123" } });
  assert.equal(bad.status, 422);

  const ok = await api("/auth/register", { method: "POST", body: { name: "Dana", email: "dana@sdu.edu.kz", password: "password123" } });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.password_hash, undefined, "never return the password hash");

  const dup = await api("/auth/register", { method: "POST", body: { name: "Dana", email: "DANA@sdu.edu.kz", password: "password123" } });
  assert.equal(dup.status, 409);
});

test("login: wrong password is 401, correct one returns a token for /auth/me", async () => {
  const wrong = await api("/auth/login", { method: "POST", body: { email: "dana@sdu.edu.kz", password: "wrong-password" } });
  assert.equal(wrong.status, 401);

  const ok = await api("/auth/login", { method: "POST", body: { email: "dana@sdu.edu.kz", password: "password123" } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.token_type, "bearer");

  const me = await api("/auth/me", { token: ok.data.access_token });
  assert.equal(me.status, 200);
  assert.equal(me.data.email, "dana@sdu.edu.kz");
});

// --- Protected routes ---
test("applying without a token or with a fake token is 401", async () => {
  const noToken = await api("/registrations", { method: "POST", body: { event_id: 1, shift_id: 1 } });
  assert.equal(noToken.status, 401);

  const fake = await api("/me/registrations", { token: "fake.token.value" });
  assert.equal(fake.status, 401);
});

test("old test headers no longer give admin access", async () => {
  const response = await fetch(baseUrl + "/admin/dashboard", { headers: { "x-user-id": "1", "x-user-role": "admin" } });
  assert.equal(response.status, 401);
});

test("student applies once: 201, then 409 for the same shift, 422 for a wrong shift", async () => {
  const token = await registerAndLogin("student1@sdu.edu.kz");

  const first = await api("/registrations", { method: "POST", token, body: { event_id: 1, shift_id: 1 } });
  assert.equal(first.status, 201);
  assert.equal(first.data.status, "Pending");

  const again = await api("/registrations", { method: "POST", token, body: { event_id: 1, shift_id: 1 } });
  assert.equal(again.status, 409);

  const wrongShift = await api("/registrations", { method: "POST", token, body: { event_id: 1, shift_id: 3 } });
  assert.equal(wrongShift.status, 422);

  const mine = await api("/me/registrations", { token });
  assert.equal(mine.status, 200);
  assert.equal(mine.data.length, 1);

  const shifts = await api("/shifts?event_id=1");
  const shift = shifts.data.find((s) => s.id === 1);
  assert.equal(shift.places_left, shift.capacity - 1, "places update after applying");
});

test("ownership: a student cannot cancel someone else's application (403)", async () => {
  const owner = await registerAndLogin("owner@sdu.edu.kz");
  const other = await registerAndLogin("other@sdu.edu.kz");

  const created = await api("/registrations", { method: "POST", token: owner, body: { event_id: 2, shift_id: 3 } });
  assert.equal(created.status, 201);

  const forbidden = await api(`/registrations/${created.data.id}`, { method: "DELETE", token: other });
  assert.equal(forbidden.status, 403);

  const deleted = await api(`/registrations/${created.data.id}`, { method: "DELETE", token: owner });
  assert.equal(deleted.status, 204);
});

test("roles: a student gets 403 on the admin dashboard, an admin gets 200", async () => {
  const student = await registerAndLogin("plain@sdu.edu.kz");
  assert.equal((await api("/admin/dashboard", { token: student })).status, 403);

  const admin = await registerAndLogin("boss@sdu.edu.kz", "admin");
  assert.equal((await api("/admin/dashboard", { token: admin })).status, 200);
});

test("organizer review changes the status the student sees", async () => {
  const student = await registerAndLogin("reviewed@sdu.edu.kz");
  const admin = await registerAndLogin("reviewer@sdu.edu.kz", "admin");

  const created = await api("/registrations", { method: "POST", token: student, body: { event_id: 4, shift_id: 5 } });
  const reviewed = await api(`/applications/${created.data.application_id}/review`, {
    method: "PATCH", token: admin, body: { status: "approved" }
  });
  assert.equal(reviewed.status, 200);

  const mine = await api("/me/registrations", { token: student });
  assert.equal(mine.data[0].status, "Accepted");
});

test("participant registration is Confirmed immediately and can be cancelled", async () => {
  const student = await registerAndLogin("participant1@sdu.edu.kz");

  const joined = await api("/registrations", {
    method: "POST",
    token: student,
    body: { event_id: 2, participation_type: "participant", message: "See you there!" }
  });
  assert.equal(joined.status, 201);
  assert.equal(joined.data.status, "Confirmed");

  const cancelled = await api(`/registrations/${joined.data.id}`, { method: "DELETE", token: student });
  assert.equal(cancelled.status, 204);
});

test("organizer CRUD, shift validation, attendance logging, and cascade delete", async () => {
  const organizer = await registerAndLogin("org_flow@sdu.edu.kz", "organizer");
  const volunteer = await registerAndLogin("vol_flow@sdu.edu.kz");

  // Invalid end_date < start_date is rejected with 422
  const badDate = await api("/events", {
    method: "POST",
    token: organizer,
    body: { title: "Bad Event", location: "Hall", category: "Charity", start_date: "2027-02-10", end_date: "2027-02-01" }
  });
  assert.equal(badDate.status, 422);

  // Create event + shift
  const ev = await api("/events", {
    method: "POST",
    token: organizer,
    body: { title: "Spring Book Drive", location: "Library", category: "Education", start_date: "2027-03-10", end_date: "2027-03-10", capacity: 20, points: 5 }
  });
  assert.equal(ev.status, 201);

  const myEvents = await api("/me/events", { token: organizer });
  assert.equal(myEvents.status, 200);
  assert.ok(myEvents.data.some((e) => e.id === ev.data.id));

  const shift = await api(`/events/${ev.data.id}/shifts`, {
    method: "POST",
    token: organizer,
    body: { title: "Book Sorting", start_time: "2027-03-10T10:00", end_time: "2027-03-10T13:00", capacity: 5 }
  });
  assert.equal(shift.status, 201);

  // Invalid shift PATCH is rejected with 422
  const badPatch = await api(`/events/shifts/${shift.data.id}`, {
    method: "PATCH",
    token: organizer,
    body: { capacity: -3 }
  });
  assert.equal(badPatch.status, 422);

  // Volunteer applies -> Organizer approves -> Organizer logs attendance
  const reg = await api("/registrations", {
    method: "POST",
    token: volunteer,
    body: { event_id: ev.data.id, shift_id: shift.data.id }
  });
  assert.equal(reg.status, 201);

  const review = await api(`/applications/${reg.data.application_id}/review`, {
    method: "PATCH",
    token: organizer,
    body: { status: "approved" }
  });
  assert.equal(review.status, 200);

  const att = await api(`/applications/${reg.data.application_id}/attendance`, {
    method: "POST",
    token: organizer,
    body: { checked_in: true, hours_logged: 3 }
  });
  assert.equal(att.status, 200);
  assert.equal(att.data.points_awarded, 5);

  const listForOrg = await api(`/registrations?event_id=${ev.data.id}`, { token: organizer });
  assert.equal(listForOrg.status, 200);
  assert.equal(listForOrg.data[0].checked_in, 1);

  // Deleting event cleans up registrations too
  const del = await api(`/events/${ev.data.id}`, { method: "DELETE", token: organizer });
  assert.equal(del.status, 204);
});

// --- Only the frontend folder is public ---
test("database, secrets and backend code are not served", async () => {
  for (const path of ["/backend/volunteer.db", "/backend/.env", "/.env", "/backend/config.js", "/package.json"]) {
    const response = await fetch(baseUrl + path);
    assert.equal(response.status, 404, path);
  }
  const page = await fetch(baseUrl + "/");
  assert.equal(page.status, 200);
  const managePage = await fetch(baseUrl + "/manage.html");
  assert.equal(managePage.status, 200);
});
