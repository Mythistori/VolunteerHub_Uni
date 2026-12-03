import Database from "./sqlite.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config } from "./config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const db = new Database(config.dbPath);
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT DEFAULT 'student',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    location TEXT NOT NULL,
    category TEXT NOT NULL,
    date TEXT,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    image TEXT DEFAULT '',
    capacity INTEGER DEFAULT 30,
    places_left INTEGER DEFAULT 30,
    points INTEGER DEFAULT 5,
    status TEXT DEFAULT 'published',
    organizer_id INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    role TEXT,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    capacity INTEGER DEFAULT 10,
    points_per_hour INTEGER DEFAULT 10,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shift_id INTEGER NOT NULL,
    volunteer_id INTEGER NOT NULL,
    status TEXT DEFAULT 'pending',
    applied_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(shift_id, volunteer_id),
    FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS attendances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id INTEGER UNIQUE NOT NULL,
    volunteer_id INTEGER NOT NULL,
    checked_in INTEGER DEFAULT 0,
    hours_logged REAL DEFAULT 0.0,
    points_awarded INTEGER DEFAULT 0,
    recorded_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS registrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    event TEXT,
    event_id INTEGER,
    shift_id INTEGER,
    application_id INTEGER,
    participation_type TEXT DEFAULT 'volunteer',
    status TEXT DEFAULT 'Pending',
    message TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE CASCADE
  );
`);

// --- Migration: link registrations to the logged-in user ---
// Databases created before this change have no user_id column, so add it.
const registrationColumns = db.prepare("PRAGMA table_info(registrations)").all().map((c) => c.name);
if (!registrationColumns.includes("user_id")) {
  db.exec("ALTER TABLE registrations ADD COLUMN user_id INTEGER REFERENCES users(id)");
  db.exec(`
    UPDATE registrations
    SET user_id = (SELECT id FROM users WHERE LOWER(users.email) = LOWER(registrations.email))
  `);
}

// Indexes for the queries the pages run most often
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_shifts_event ON shifts(event_id);
  CREATE INDEX IF NOT EXISTS idx_registrations_event ON registrations(event_id);
  CREATE INDEX IF NOT EXISTS idx_registrations_shift ON registrations(shift_id);
  CREATE INDEX IF NOT EXISTS idx_registrations_user ON registrations(user_id);
  CREATE INDEX IF NOT EXISTS idx_attendances_volunteer ON attendances(volunteer_id);
`);

// --- Seed events and shifts on first run so the pages have data immediately ---
const eventCount = db.prepare("SELECT COUNT(*) AS count FROM events").get().count;
const seedPath = path.join(__dirname, "data", "seed.json");

if (eventCount === 0 && fs.existsSync(seedPath)) {
  const seed = JSON.parse(fs.readFileSync(seedPath, "utf-8"));

  const insertEvent = db.prepare(`
    INSERT INTO events (id, title, description, location, category, date, start_date, end_date,
                        image, capacity, places_left, points, status, organizer_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', 1)
  `);
  const insertShift = db.prepare(`
    INSERT INTO shifts (id, event_id, title, role, start_time, end_time, capacity, points_per_hour)
    VALUES (?, ?, ?, ?, ?, ?, ?, 10)
  `);

  const seedAll = db.transaction(() => {
    for (const ev of seed.events || []) {
      insertEvent.run(
        ev.id, ev.title, ev.description || "", ev.location, ev.category,
        ev.date, ev.date, ev.date, ev.image || "",
        ev.capacity ?? 30, ev.capacity ?? 30, ev.points ?? 5
      );
    }
    for (const sh of seed.shifts || []) {
      insertShift.run(sh.id, sh.event_id, sh.role, sh.role, sh.start_time, sh.end_time, sh.capacity ?? 10);
    }
  });
  seedAll();
}

export default db;
