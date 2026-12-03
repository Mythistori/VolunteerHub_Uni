// Routes used by the frontend pages: shifts with free places, applying, "my applications".
// Applying requires login, and every student sees and changes only their own records
// (Lecture 12: authentication + ownership).
import express from "express";
import db from "../db.js";
import { requireAuth, requireRole, isEventOwnerOrAdmin } from "../middleware/auth.js";

const router = express.Router();

const ACTIVE = "status != 'Rejected'";
const MAX_MESSAGE_LENGTH = 500;

// --- Public: shifts with places calculated from active applications ---
router.get("/shifts", (req, res) => {
  const { event_id } = req.query;
  let query = `
    SELECT s.*, COALESCE(s.role, s.title) AS role,
           (SELECT COUNT(*) FROM registrations r WHERE r.shift_id = s.id AND r.${ACTIVE}) AS taken
    FROM shifts s
  `;
  const params = [];
  if (event_id) {
    query += " WHERE s.event_id = ?";
    params.push(event_id);
  }

  const shifts = db.prepare(`${query} ORDER BY s.start_time`).all(...params).map((s) => ({
    ...s,
    places_left: Math.max(s.capacity - s.taken, 0)
  }));
  res.json(shifts);
});

// --- Logged-in student: apply for an event or a volunteer shift ---
function validateApplication(body) {
  const { event_id, shift_id, participation_type = "volunteer", message = "" } = body;

  if (!Number.isInteger(event_id)) return "event_id must be a number.";
  if (!["volunteer", "participant"].includes(participation_type)) {
    return "participation_type must be 'volunteer' or 'participant'.";
  }
  if (participation_type === "volunteer" && !Number.isInteger(shift_id)) {
    return "Choose a shift to volunteer.";
  }
  if (typeof message !== "string" || message.length > MAX_MESSAGE_LENGTH) {
    return `Message must be at most ${MAX_MESSAGE_LENGTH} characters.`;
  }
  return null;
}

router.post("/registrations", requireAuth, (req, res) => {
  const body = req.body || {};
  const error = validateApplication(body);
  if (error) return res.status(422).json({ detail: error });

  const { event_id, participation_type = "volunteer" } = body;
  const message = (body.message || "").trim();
  const shift_id = participation_type === "volunteer" ? body.shift_id : null;
  const user = req.user;

  const event = db.prepare("SELECT * FROM events WHERE id = ?").get(event_id);
  if (!event) return res.status(404).json({ detail: "Event not found." });

  let shift = null;
  if (shift_id) {
    shift = db.prepare("SELECT * FROM shifts WHERE id = ?").get(shift_id);
    if (!shift || shift.event_id !== event_id) {
      return res.status(422).json({ detail: "This shift does not belong to the event." });
    }
  }

  const endsAt = shift ? shift.end_time : `${event.end_date.slice(0, 10)}T23:59`;
  if (new Date(endsAt) < new Date()) {
    return res.status(409).json({ detail: "This event has already ended." });
  }

  // One active application per shift (volunteer) or per event (participant)
  const duplicate = shift
    ? db.prepare(`SELECT id FROM registrations WHERE user_id = ? AND shift_id = ? AND ${ACTIVE}`).get(user.id, shift.id)
    : db.prepare(`SELECT id FROM registrations WHERE user_id = ? AND event_id = ? AND shift_id IS NULL AND ${ACTIVE}`).get(user.id, event_id);
  if (duplicate) {
    return res.status(409).json({ detail: "You have already applied for this." });
  }

  // Free places
  if (shift) {
    const taken = db.prepare(`SELECT COUNT(*) AS c FROM registrations WHERE shift_id = ? AND ${ACTIVE}`).get(shift.id).c;
    if (taken >= shift.capacity) return res.status(409).json({ detail: "This shift is already full." });
  }
  const eventTaken = db.prepare(`SELECT COUNT(*) AS c FROM registrations WHERE event_id = ? AND ${ACTIVE}`).get(event_id).c;
  if (eventTaken >= event.capacity) return res.status(409).json({ detail: "This event is already full." });

  // Save the registration and, for volunteers, the organizer's application in one transaction
  const save = db.transaction(() => {
    let applicationId = null;

    if (shift) {
      const existing = db.prepare("SELECT id FROM applications WHERE shift_id = ? AND volunteer_id = ?").get(shift.id, user.id);
      if (existing) {
        // Applying again after a rejection: reuse the application,
        // and detach the old rejected registration so its status stays "Rejected"
        db.prepare("UPDATE registrations SET application_id = NULL WHERE application_id = ?").run(existing.id);
        db.prepare("UPDATE applications SET status = 'pending', applied_at = CURRENT_TIMESTAMP WHERE id = ?").run(existing.id);
        applicationId = existing.id;
      } else {
        applicationId = db.prepare("INSERT INTO applications (shift_id, volunteer_id, status) VALUES (?, ?, 'pending')")
          .run(shift.id, user.id).lastInsertRowid;
      }
    }

    const initialStatus = shift ? "Pending" : "Confirmed";

    return db.prepare(`
      INSERT INTO registrations (user_id, full_name, email, event_id, shift_id, application_id,
                                 participation_type, status, message)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(user.id, user.name, user.email, event_id, shift_id, applicationId, participation_type, initialStatus, message).lastInsertRowid;
  });

  const id = save();
  res.status(201).json(db.prepare("SELECT * FROM registrations WHERE id = ?").get(id));
});

// --- Logged-in student: my applications with event, shift and attendance ---
router.get("/me/registrations", requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT r.id, r.event_id, r.shift_id, r.participation_type, r.status, r.message, r.created_at,
           e.title AS event_title, e.category, e.date AS event_date, e.location, e.points AS event_points,
           COALESCE(s.role, s.title) AS shift_role, s.start_time, s.end_time,
           COALESCE(a.checked_in, 0) AS checked_in,
           COALESCE(a.hours_logged, 0) AS hours_logged,
           COALESCE(a.points_awarded, 0) AS points_awarded
    FROM registrations r
    JOIN events e ON e.id = r.event_id
    LEFT JOIN shifts s ON s.id = r.shift_id
    LEFT JOIN attendances a ON a.application_id = r.application_id
    WHERE r.user_id = ?
    ORDER BY COALESCE(s.start_time, e.start_date) DESC
  `).all(req.user.id);

  res.json(rows);
});

// --- Cancel my own application (owner or admin only) ---
router.delete("/registrations/:id", requireAuth, (req, res) => {
  const registration = db.prepare("SELECT * FROM registrations WHERE id = ?").get(req.params.id);
  if (!registration) return res.status(404).json({ detail: "Application not found." });

  if (registration.user_id !== req.user.id && req.user.role !== "admin") {
    return res.status(403).json({ detail: "You can cancel only your own applications." });
  }

  const attended = registration.application_id &&
    db.prepare("SELECT checked_in FROM attendances WHERE application_id = ?").get(registration.application_id)?.checked_in;
  if (attended) {
    return res.status(409).json({ detail: "Completed shifts cannot be cancelled." });
  }

  db.transaction(() => {
    if (registration.application_id) {
      db.prepare("DELETE FROM applications WHERE id = ?").run(registration.application_id);
    }
    db.prepare("DELETE FROM registrations WHERE id = ?").run(registration.id);
  })();

  res.status(204).send();
});

// --- Organizer of the event or admin: list of applications ---
const REGISTRATION_DETAILS_SQL = `
  SELECT r.*, e.title AS event_title,
         COALESCE(s.role, s.title) AS shift_role, s.start_time, s.end_time,
         COALESCE(a.checked_in, 0) AS checked_in,
         COALESCE(a.hours_logged, 0) AS hours_logged,
         COALESCE(a.points_awarded, 0) AS points_awarded
  FROM registrations r
  LEFT JOIN events e ON e.id = r.event_id
  LEFT JOIN shifts s ON s.id = r.shift_id
  LEFT JOIN attendances a ON a.application_id = r.application_id
`;

router.get("/registrations", requireAuth, requireRole("organizer", "admin"), (req, res) => {
  const { event_id } = req.query;

  if (!event_id) {
    if (req.user.role !== "admin") {
      return res.status(422).json({ detail: "event_id is required." });
    }
    return res.json(db.prepare(`${REGISTRATION_DETAILS_SQL} ORDER BY r.created_at DESC`).all());
  }

  const event = db.prepare("SELECT * FROM events WHERE id = ?").get(event_id);
  if (!event) return res.status(404).json({ detail: "Event not found." });
  if (!isEventOwnerOrAdmin(event, req.user)) {
    return res.status(403).json({ detail: "Forbidden" });
  }

  res.json(db.prepare(`${REGISTRATION_DETAILS_SQL} WHERE r.event_id = ? ORDER BY r.created_at DESC`).all(event_id));
});

// --- Organizer or admin: events I can manage ---
router.get("/me/events", requireAuth, requireRole("organizer", "admin"), (req, res) => {
  if (req.user.role === "admin") {
    return res.json(db.prepare("SELECT * FROM events ORDER BY id ASC").all());
  }
  res.json(db.prepare("SELECT * FROM events WHERE organizer_id = ? ORDER BY id ASC").all(req.user.id));
});

export default router;
