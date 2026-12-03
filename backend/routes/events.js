import express from "express";
import db from "../db.js";
import { requireAuth, requireRole, isEventOwnerOrAdmin } from "../middleware/auth.js";

const router = express.Router();

// places_left is calculated from active registrations, so it is always up to date
const EVENT_SELECT = `
  SELECT e.id, e.title, e.description, e.location, e.category, e.date, e.start_date, e.end_date,
         e.image, e.capacity, e.points, e.status, e.organizer_id,
         MAX(e.capacity - (
           SELECT COUNT(*) FROM registrations r
           WHERE r.event_id = e.id AND r.status != 'Rejected'
         ), 0) AS places_left
  FROM events e
`;

function getEvent(id) {
  return db.prepare(`${EVENT_SELECT} WHERE e.id = ?`).get(id);
}

function isPositiveInt(value, max) {
  return Number.isInteger(value) && value >= 0 && value <= max;
}

// Returns an error message or null
function validateEventFields(body, { partial }) {
  const required = ["title", "location", "category", "start_date", "end_date"];
  for (const field of required) {
    const value = body[field];
    if (value === undefined && partial) continue;
    if (typeof value !== "string" || value.trim() === "" || value.length > 200) {
      return `${field} is required (up to 200 characters).`;
    }
  }
  if (body.start_date !== undefined && isNaN(new Date(body.start_date))) {
    return "start_date must be a valid date.";
  }
  if (body.end_date !== undefined && isNaN(new Date(body.end_date))) {
    return "end_date must be a valid date.";
  }
  if (body.start_date !== undefined && body.end_date !== undefined &&
      new Date(body.end_date) < new Date(body.start_date)) {
    return "end_date cannot be earlier than start_date.";
  }
  if (body.status !== undefined && !["published", "draft", "cancelled"].includes(body.status)) {
    return "status must be 'published', 'draft', or 'cancelled'.";
  }
  if (body.capacity !== undefined && (!isPositiveInt(body.capacity, 10000) || body.capacity < 1)) {
    return "capacity must be a whole number from 1 to 10000.";
  }
  if (body.points !== undefined && !isPositiveInt(body.points, 100)) {
    return "points must be a whole number from 0 to 100.";
  }
  return null;
}

// --- EVENT CRUD ---
router.post("/", requireAuth, requireRole("organizer", "admin"), (req, res) => {
  const body = req.body || {};
  const error = validateEventFields(body, { partial: false });
  if (error) return res.status(422).json({ detail: error });

  const { title, description = "", location, category, start_date, end_date,
          image = "", capacity = 30, points = 5 } = body;

  const info = db
    .prepare(
      `INSERT INTO events (title, description, location, category, date, start_date, end_date,
                           image, capacity, places_left, points, organizer_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(title, description, location, category, start_date.slice(0, 10), start_date, end_date,
         image, capacity, capacity, points, req.user.id);

  res.status(201).json(getEvent(info.lastInsertRowid));
});

router.get("/", (req, res) => {
  const { category, status } = req.query;
  let query = `${EVENT_SELECT} WHERE 1=1`;
  const params = [];

  if (category) {
    query += " AND e.category = ?";
    params.push(category);
  }
  if (status && status !== "all") {
    query += " AND e.status = ?";
    params.push(status);
  } else if (!status) {
    query += " AND e.status = 'published'";
  }

  res.json(db.prepare(`${query} ORDER BY e.start_date`).all(...params));
});

router.get("/:id", (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ detail: "Event not found" });
  res.json(event);
});

router.patch("/:id", requireAuth, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ detail: "Event not found" });
  if (!isEventOwnerOrAdmin(event, req.user)) {
    return res.status(403).json({ detail: "Forbidden" });
  }

  const body = req.body || {};
  const error = validateEventFields(body, { partial: true });
  if (error) return res.status(422).json({ detail: error });

  const nextStart = body.start_date ?? event.start_date;
  const nextEnd = body.end_date ?? event.end_date;
  if (new Date(nextEnd) < new Date(nextStart)) {
    return res.status(422).json({ detail: "end_date cannot be earlier than start_date." });
  }

  const allowed = ["title", "description", "location", "category", "start_date", "end_date",
                   "status", "image", "capacity", "points"];
  const updates = [];
  const values = [];

  for (const key of allowed) {
    if (body[key] !== undefined) {
      updates.push(`${key} = ?`);
      values.push(body[key]);
    }
  }
  if (body.start_date !== undefined) {
    updates.push("date = ?");
    values.push(body.start_date.slice(0, 10));
  }

  if (updates.length > 0) {
    values.push(req.params.id);
    db.prepare(`UPDATE events SET ${updates.join(", ")} WHERE id = ?`).run(...values);
  }

  res.json(getEvent(req.params.id));
});

router.delete("/:id", requireAuth, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ detail: "Event not found" });
  if (!isEventOwnerOrAdmin(event, req.user)) {
    return res.status(403).json({ detail: "Forbidden" });
  }

  db.transaction(() => {
    db.prepare("DELETE FROM registrations WHERE event_id = ?").run(req.params.id);
    db.prepare("DELETE FROM events WHERE id = ?").run(req.params.id);
  })();
  res.status(204).send();
});

// --- SHIFT MANAGEMENT ---
router.post("/:eventId/shifts", requireAuth, (req, res) => {
  const event = getEvent(req.params.eventId);
  if (!event) return res.status(404).json({ detail: "Event not found" });
  if (!isEventOwnerOrAdmin(event, req.user)) {
    return res.status(403).json({ detail: "Forbidden" });
  }

  const { title, start_time, end_time, capacity = 10, points_per_hour = 10 } = req.body || {};
  if (!title || typeof title !== "string" || title.trim() === "" || !start_time || !end_time) {
    return res.status(422).json({ detail: "Missing required shift fields" });
  }
  if (isNaN(new Date(start_time)) || isNaN(new Date(end_time)) || new Date(end_time) <= new Date(start_time)) {
    return res.status(422).json({ detail: "end_time must be after start_time" });
  }
  if (!isPositiveInt(capacity, 1000) || capacity < 1) {
    return res.status(422).json({ detail: "capacity must be a whole number from 1 to 1000." });
  }

  const cleanTitle = title.trim();
  const info = db
    .prepare(
      `INSERT INTO shifts (event_id, title, role, start_time, end_time, capacity, points_per_hour)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.params.eventId, cleanTitle, cleanTitle, start_time, end_time, capacity, points_per_hour);

  res.status(201).json(db.prepare("SELECT * FROM shifts WHERE id = ?").get(info.lastInsertRowid));
});

router.get("/:eventId/shifts", (req, res) => {
  const event = getEvent(req.params.eventId);
  if (!event) return res.status(404).json({ detail: "Event not found" });

  res.json(db.prepare("SELECT * FROM shifts WHERE event_id = ?").all(req.params.eventId));
});

router.patch("/shifts/:shiftId", requireAuth, (req, res) => {
  const shift = db.prepare("SELECT * FROM shifts WHERE id = ?").get(req.params.shiftId);
  if (!shift) return res.status(404).json({ detail: "Shift not found" });

  const event = getEvent(shift.event_id);
  if (!isEventOwnerOrAdmin(event, req.user)) {
    return res.status(403).json({ detail: "Forbidden" });
  }

  const body = req.body || {};
  if (body.title !== undefined && (typeof body.title !== "string" || body.title.trim() === "" || body.title.length > 200)) {
    return res.status(422).json({ detail: "Shift title is required (up to 200 characters)." });
  }
  if (body.capacity !== undefined && (!isPositiveInt(body.capacity, 1000) || body.capacity < 1)) {
    return res.status(422).json({ detail: "capacity must be a whole number from 1 to 1000." });
  }
  if (body.points_per_hour !== undefined && !isPositiveInt(body.points_per_hour, 100)) {
    return res.status(422).json({ detail: "points_per_hour must be a whole number from 0 to 100." });
  }

  const nextStart = body.start_time ?? shift.start_time;
  const nextEnd = body.end_time ?? shift.end_time;
  if (isNaN(new Date(nextStart)) || isNaN(new Date(nextEnd)) || new Date(nextEnd) <= new Date(nextStart)) {
    return res.status(422).json({ detail: "end_time must be after start_time" });
  }

  const allowed = ["title", "start_time", "end_time", "capacity", "points_per_hour"];
  const updates = [];
  const values = [];

  for (const key of allowed) {
    if (body[key] !== undefined) {
      updates.push(`${key} = ?`);
      values.push(key === "title" ? body.title.trim() : body[key]);
    }
  }
  if (body.title !== undefined) {
    updates.push("role = ?");
    values.push(body.title.trim());
  }

  if (updates.length > 0) {
    values.push(req.params.shiftId);
    db.prepare(`UPDATE shifts SET ${updates.join(", ")} WHERE id = ?`).run(...values);
  }

  res.json(db.prepare("SELECT * FROM shifts WHERE id = ?").get(req.params.shiftId));
});

router.delete("/shifts/:shiftId", requireAuth, (req, res) => {
  const shift = db.prepare("SELECT * FROM shifts WHERE id = ?").get(req.params.shiftId);
  if (!shift) return res.status(404).json({ detail: "Shift not found" });

  const event = getEvent(shift.event_id);
  if (!isEventOwnerOrAdmin(event, req.user)) {
    return res.status(403).json({ detail: "Forbidden" });
  }

  db.transaction(() => {
    db.prepare("DELETE FROM registrations WHERE shift_id = ?").run(req.params.shiftId);
    db.prepare("DELETE FROM shifts WHERE id = ?").run(req.params.shiftId);
  })();
  res.status(204).send();
});

export default router;
