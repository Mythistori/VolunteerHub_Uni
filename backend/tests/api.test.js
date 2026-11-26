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

// --- Only the frontend folder is public ---
test("database, secrets and backend code are not served", async () => {
  for (const path of ["/backend/volunteer.db", "/backend/.env", "/.env", "/backend/config.js", "/package.json"]) {
    const response = await fetch(baseUrl + path);
    assert.equal(response.status, 404, path);
  }
  const page = await fetch(baseUrl + "/");
  assert.equal(page.status, 200);
});
