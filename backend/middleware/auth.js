// Authentication and authorization middleware (Lecture 12).
// Only a valid JWT identifies a user: there is no other way in.
import jwt from "jsonwebtoken";
import db from "../db.js";
import { config } from "../config.js";

function unauthorized(res, message) {
  // WWW-Authenticate tells the client which scheme to use (Lecture 12, slide 4)
  res.set("WWW-Authenticate", "Bearer");
  return res.status(401).json({ detail: message });
}

// Reads the Bearer token and loads the user. Returns null when there is no token.
function userFromRequest(req) {
  const header = req.get("Authorization") || "";
  if (!header.startsWith("Bearer ")) return null;

  const payload = jwt.verify(header.slice(7), config.jwtSecret, { algorithms: ["HS256"] });
  return db.prepare("SELECT id, name, email, role FROM users WHERE id = ?").get(Number(payload.sub)) || false;
}

// 401 unless the request carries a valid token of an existing user
export function requireAuth(req, res, next) {
  try {
    const user = userFromRequest(req);
    if (user === null) return unauthorized(res, "Log in to continue.");
    if (user === false) return unauthorized(res, "User no longer exists.");
    req.user = user;
    next();
  } catch {
    return unauthorized(res, "Your session has expired. Please log in again.");
  }
}

// 403 unless the logged-in user has one of the roles. Use after requireAuth.
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ detail: "You do not have permission to do this." });
    }
    next();
  };
}

export function isEventOwnerOrAdmin(event, user) {
  return event.organizer_id === user.id || user.role === "admin";
}
