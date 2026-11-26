// All configuration comes from environment variables (Lecture 12, slide 23).
// Secrets live in backend/.env, which is never committed to Git.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(__dirname, ".env");

// Node 20.12+ can read .env files without extra packages
if (fs.existsSync(envFile) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envFile);
}

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error(
    "JWT_SECRET is missing or shorter than 32 characters.\n" +
    "Copy backend/.env.example to backend/.env and put a random secret there:\n" +
    "  node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\""
  );
}

const defaultOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5500", // VS Code Live Server
  "http://127.0.0.1:5500"
];

export const config = {
  port: Number(process.env.PORT) || 3000,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1h",
  // A relative DB_PATH is resolved from backend/, so it works from any folder
  dbPath: process.env.DB_PATH === ":memory:"
    ? ":memory:"
    : path.resolve(__dirname, process.env.DB_PATH || "volunteer.db"),
  frontendOrigins: process.env.FRONTEND_ORIGINS
    ? process.env.FRONTEND_ORIGINS.split(",").map((o) => o.trim())
    : defaultOrigins
};
