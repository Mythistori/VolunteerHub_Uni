import express from "express";
import db from "../db.js";
import { requireAuth, isEventOwnerOrAdmin } from "../middleware/auth.js";

const router = express.Router();

// Social GPA points come from the event and are given once per event,
// even if the student worked several shifts of the same event.
function pointsForAttendance(application, event) {
  const alreadyRewarded = db.prepare(`
    SELECT COUNT(*) AS c
    FROM attendances at
    JOIN applications ap ON ap.id = at.application_id
    JOIN shifts s ON s.id = ap.shift_id
    WHERE at.volunteer_id = ? AND s.event_id = ? AND at.points_awarded > 0 AND at.application_id != ?
  `).get(application.volunteer_id, event.id, application.id).c;

  return alreadyRewarded > 0 ? 0 : event.points;
}

// Record check-in and hours for an approved application (organizer of the event or admin)
router.post("/applications/:applicationId/attendance", requireAuth, (req, res) => {
  const { checked_in = true, hours_logged = 0 } = req.body || {};
  const hours = Number(hours_logged);
  if (!Number.isFinite(hours) || hours < 0 || hours > 24) {
    return res.status(422).json({ detail: "hours_logged must be between 0 and 24" });
  }

  const application = db
    .prepare("SELECT * FROM applications WHERE id = ?")
    .get(req.params.applicationId);
  if (!application) return res.status(404).json({ detail: "Application not found" });
  if (application.status !== "approved") {
    return res.status(400).json({ detail: "Cannot log attendance for an unapproved application" });
  }

  const shift = db.prepare("SELECT * FROM shifts WHERE id = ?").get(application.shift_id);
  const event = db.prepare("SELECT * FROM events WHERE id = ?").get(shift.event_id);

  if (!isEventOwnerOrAdmin(event, req.user)) {
    return res.status(403).json({ detail: "Forbidden" });
  }

  const finalHours = checked_in ? hours : 0;
  const pointsAwarded = checked_in ? pointsForAttendance(application, event) : 0;

  db.prepare(`
    INSERT INTO attendances (application_id, volunteer_id, checked_in, hours_logged, points_awarded)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(application_id) DO UPDATE SET
      checked_in = excluded.checked_in,
      hours_logged = excluded.hours_logged,
      points_awarded = excluded.points_awarded,
      recorded_at = CURRENT_TIMESTAMP
  `).run(application.id, application.volunteer_id, checked_in ? 1 : 0, finalHours, pointsAwarded);

  res.json(db.prepare("SELECT * FROM attendances WHERE application_id = ?").get(application.id));
});

// Hours and points of a volunteer: the volunteer themselves, an organizer or an admin
router.get("/volunteers/:volunteerId/points", requireAuth, (req, res) => {
  const volunteerId = Number(req.params.volunteerId);
  if (volunteerId !== req.user.id && !["organizer", "admin"].includes(req.user.role)) {
    return res.status(403).json({ detail: "You can view only your own points." });
  }

  const stats = db
    .prepare(
      `SELECT
         COALESCE(SUM(hours_logged), 0) AS total_hours,
         COALESCE(SUM(points_awarded), 0) AS total_points,
         COUNT(CASE WHEN checked_in = 1 THEN 1 END) AS shifts_attended
       FROM attendances
       WHERE volunteer_id = ?`
    )
    .get(volunteerId);

  res.json({
    volunteer_id: volunteerId,
    total_hours: Number(stats.total_hours.toFixed(2)),
    total_points: stats.total_points,
    shifts_attended: stats.shifts_attended,
  });
});

export default router;
