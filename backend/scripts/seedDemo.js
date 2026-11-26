// Creates demo accounts and applications for the defense.
// Run once: npm run seed   (safe to run again: existing accounts are skipped)
import { createRequire } from "module";
import db from "../db.js";

const require = createRequire(import.meta.url);
const { hashPassword } = require("../auth.cjs");

const accounts = [
  { name: "Admin", email: "admin@sdu.edu.kz", password: "Admin12345", role: "admin" },
  { name: "Event Organizer", email: "organizer@sdu.edu.kz", password: "Organizer12345", role: "organizer" },
  { name: "Patrick Jane", email: "student@sdu.edu.kz", password: "Student12345", role: "student" }
];

const ids = {};
for (const account of accounts) {
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(account.email);
  if (existing) {
    ids[account.role] = existing.id;
    console.log(`exists   ${account.email}`);
    continue;
  }
  const hash = await hashPassword(account.password);
  ids[account.role] = db
    .prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)")
    .run(account.name, account.email, hash, account.role).lastInsertRowid;
  console.log(`created  ${account.email} / ${account.password} (${account.role})`);
}

// Seeded events belong to the organizer account
db.prepare("UPDATE events SET organizer_id = ? WHERE organizer_id = 1").run(ids.organizer);

// Student applications with every status: completed, accepted, rejected, pending
const student = db.prepare("SELECT * FROM users WHERE id = ?").get(ids.student);
const hasApplications = db.prepare("SELECT COUNT(*) AS c FROM registrations WHERE user_id = ?").get(student.id).c > 0;

const demo = [
  { shift_id: 7, status: "approved", attended: true },  // Autumn Tree Planting (past)
  { shift_id: 3, status: "approved" },                  // Student Tech Meetup
  { shift_id: 5, status: "rejected" },                  // Campus Clean-up Day
  { shift_id: 1, status: "pending" }                    // Campus Charity Fair
];
const frontendStatus = { approved: "Accepted", rejected: "Rejected", pending: "Pending" };

if (!hasApplications) {
  db.transaction(() => {
    for (const item of demo) {
      const shift = db.prepare("SELECT * FROM shifts WHERE id = ?").get(item.shift_id);
      if (!shift) continue;
      const event = db.prepare("SELECT * FROM events WHERE id = ?").get(shift.event_id);

      const appId = db
        .prepare("INSERT INTO applications (shift_id, volunteer_id, status) VALUES (?, ?, ?)")
        .run(shift.id, student.id, item.status).lastInsertRowid;

      db.prepare(`
        INSERT INTO registrations (user_id, full_name, email, event_id, shift_id, application_id,
                                   participation_type, status, message)
        VALUES (?, ?, ?, ?, ?, ?, 'volunteer', ?, '')
      `).run(student.id, student.name, student.email, event.id, shift.id, appId, frontendStatus[item.status]);

      if (item.attended) {
        const hours = (new Date(shift.end_time) - new Date(shift.start_time)) / 3600000;
        db.prepare(`
          INSERT INTO attendances (application_id, volunteer_id, checked_in, hours_logged, points_awarded)
          VALUES (?, ?, 1, ?, ?)
        `).run(appId, student.id, hours, event.points);
      }
    }
  })();
  console.log("created  demo applications for student@sdu.edu.kz");
} else {
  console.log("exists   demo applications");
}
