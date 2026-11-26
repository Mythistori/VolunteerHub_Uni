const argon2 = require("argon2");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateRegistration(name, email, password) {
    if (typeof name !== "string" || name.trim() === "" || name.trim().length > 100) {
        return "Name is required (up to 100 characters).";
    }

    if (typeof email !== "string" || !EMAIL_PATTERN.test(email.trim())) {
        return "Enter a valid email address.";
    }

    // Upper limit stops very long inputs from slowing down hashing
    if (typeof password !== "string" || password.length < 8 || password.length > 128) {
        return "Password must be 8 to 128 characters long.";
    }

    return null;
}

async function hashPassword(password) {
    return argon2.hash(password);
}

async function verifyPassword(passwordHash, password) {
    try {
        return await argon2.verify(passwordHash, password);
    } catch {
        // Not a valid Argon2 hash (for example an old placeholder): never matches
        return false;
    }
}

async function prepareRegistration(name, email, password) {
    const error = validateRegistration(name, email, password);

    if (error) {
        return { error };
    }

    const passwordHash = await hashPassword(password);

    return {
        user: {
            name: name.trim(),
            email: email.trim().toLowerCase(),
            password_hash: passwordHash,
            role: "student"
        }
    };
}

module.exports = {
    validateRegistration,
    hashPassword,
    verifyPassword,
    prepareRegistration
};
