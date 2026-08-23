const jwt = require("jsonwebtoken");
const pool = require("../db");

async function authenticateToken(req, res, next) {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Authentication required"
            });
        }

        const token = authHeader.split(" ")[1];

        // Verify JWT
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        // Check whether this token was logged out
        const revoked = await pool.query(
            "SELECT id FROM revoked_tokens WHERE jti = $1",
            [decoded.jti]
        );

        if (revoked.rows.length > 0) {
            return res.status(401).json({
                message: "Session has been invalidated"
            });
        }

        // Store authenticated user information
        req.user = {
            id: decoded.userId,
            email: decoded.email,
            jti: decoded.jti
        };

        next();

    } catch (error) {
        return res.status(401).json({
            message: "Invalid or expired token"
        });
    }
}

module.exports = authenticateToken;