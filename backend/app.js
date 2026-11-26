import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

import db from "./db.js";
import { config } from "./config.js";
import eventRoutes from "./routes/events.js";
import registrationRoutes from "./routes/registrations.js";
import applicationRoutes from "./routes/applications.js";
import attendanceRoutes from "./routes/attendance.js";
import adminRoutes from "./routes/admin.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Only this folder is public. The database, .env and backend code are never served.
const frontendDir = path.resolve(__dirname, "..", "frontend");

const require = createRequire(import.meta.url);
const createAuthRouter = require("./authRoutes.cjs");

// Older versions created placeholder accounts when someone applied without logging in.
// Registering with that email turns the placeholder into a real account.
const GUEST_PASSWORD = "guest_placeholder";

const authRouter = createAuthRouter({
  jwtSecret: config.jwtSecret,
  expiresIn: config.jwtExpiresIn,

  createUser: async (newUser) => {
    const existing = db.prepare("SELECT id, password_hash FROM users WHERE email = ?").get(newUser.email);

    if (existing && existing.password_hash !== GUEST_PASSWORD) return null;

    if (existing) {
      db.prepare("UPDATE users SET name = ?, password_hash = ?, role = 'student' WHERE id = ?")
        .run(newUser.name, newUser.password_hash, existing.id);
    } else {
      db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)")
        .run(newUser.name, newUser.email, newUser.password_hash, newUser.role || "student");
    }

    return db.prepare("SELECT id, name, email, role FROM users WHERE email = ?").get(newUser.email);
  },

  findUserByEmail: async (email) =>
    db.prepare("SELECT * FROM users WHERE email = ?").get(email) || null,

  findUserById: async (id) =>
    db.prepare("SELECT id, name, email, role FROM users WHERE id = ?").get(id) || null
});

export function createApp() {
  const app = express();

  // CORS: list the exact frontend origins (Lecture 13, slide 15).
  // CORS is a browser rule, not a permission check: routes still verify the JWT.
  app.use(cors({
    origin: config.frontendOrigins,
    methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type"]
  }));
  app.use(express.json({ limit: "20kb" }));

  // --- API ---
  app.use("/auth", authRouter);
  app.use("/events", eventRoutes);
  app.use("/", registrationRoutes);
  app.use("/", applicationRoutes);
  app.use("/", attendanceRoutes);
  app.use("/admin", adminRoutes);

  // --- Frontend ---
  app.get("/main_page.html", (req, res) => res.redirect(301, "/")); // old address
  app.use(express.static(frontendDir));

  // Unknown address: JSON 404 instead of an HTML error page
  app.use((req, res) => {
    res.status(404).json({ detail: "Not found." });
  });

  // Unexpected errors: log the details on the server, send a short message to the client
  // (Lecture 13, slide 26: do not expose internal server details)
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ detail: "Request body is not valid JSON." });
    }
    if (err.type === "entity.too.large") {
      return res.status(413).json({ detail: "Request body is too large." });
    }
    console.error(err);
    res.status(500).json({ detail: "Something went wrong on the server." });
  });

  return app;
}
