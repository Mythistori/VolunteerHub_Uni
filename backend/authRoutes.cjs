const jwt = require("jsonwebtoken");
const express = require("express");

const { prepareRegistration, verifyPassword } = require("./auth.cjs");

// createUser(user) -> public user, or null when the email is taken
// findUserByEmail(email) -> user row with password_hash, or null
// findUserById(id) -> public user (id, name, email, role), or null
function createAuthRouter({ createUser, findUserByEmail, findUserById, jwtSecret, expiresIn = "1h" }) {
    if (!jwtSecret) {
        throw new Error("JWT_SECRET is required.");
    }

    const router = express.Router();

    router.post("/register", async (req, res, next) => {
        try {
            const { name, email, password } = req.body || {};
            const result = await prepareRegistration(name, email, password);

            if (result.error) {
                // 422: the request body failed validation (Lecture 11, slide 25)
                return res.status(422).json({ detail: result.error });
            }

            const user = await createUser(result.user);

            if (user === null) {
                return res.status(409).json({ detail: "Email is already registered." });
            }

            return res.status(201).json({
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            });
        } catch (error) {
            next(error);
        }
    });

    router.post("/login", async (req, res, next) => {
        try {
            const { email, password } = req.body || {};

            if (typeof email !== "string" || typeof password !== "string") {
                return res.status(422).json({ detail: "Enter your email and password." });
            }

            const user = await findUserByEmail(email.trim().toLowerCase());

            // Same message for a wrong email and a wrong password
            if (!user || !(await verifyPassword(user.password_hash, password))) {
                return res.status(401).json({ detail: "Invalid email or password." });
            }

            const accessToken = jwt.sign({}, jwtSecret, {
                algorithm: "HS256",
                subject: String(user.id),
                expiresIn
            });

            return res.json({ access_token: accessToken, token_type: "bearer" });
        } catch (error) {
            next(error);
        }
    });

    // Who am I? Used by the frontend after login
    router.get("/me", async (req, res, next) => {
        const authorization = req.get("Authorization") || "";
        if (!authorization.startsWith("Bearer ")) {
            res.set("WWW-Authenticate", "Bearer");
            return res.status(401).json({ detail: "Token is required." });
        }

        let payload;
        try {
            payload = jwt.verify(authorization.slice(7), jwtSecret, { algorithms: ["HS256"] });
        } catch {
            res.set("WWW-Authenticate", "Bearer");
            return res.status(401).json({ detail: "Invalid or expired token." });
        }

        try {
            const user = await findUserById(Number(payload.sub));
            if (!user) {
                return res.status(401).json({ detail: "User no longer exists." });
            }
            return res.json(user);
        } catch (error) {
            next(error);
        }
    });

    return router;
}

module.exports = createAuthRouter;
