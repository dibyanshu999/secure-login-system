const express = require("express");
const path = require("path");
const fs = require("fs");
const pool = require("../db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();


// ======================================
// GET /files
// Return ONLY logged-in user's files
// ======================================
router.get("/files", authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT id, filename, created_at
             FROM files
             WHERE owner_id = $1
             ORDER BY id`,
            [req.user.id]
        );

        res.json({
            files: result.rows
        });

    } catch (error) {
        console.error("Files error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
});


// ======================================
// GET /files/:id
// Get one file's information
// ======================================
router.get("/files/:id", authenticateToken, async (req, res) => {
    try {
        const fileId = Number(req.params.id);

        if (!Number.isInteger(fileId)) {
            return res.status(400).json({
                message: "Invalid file ID"
            });
        }

        const result = await pool.query(
            `SELECT id, filename, created_at
             FROM files
             WHERE id = $1`,
            [fileId]
        );

        // File does not exist
        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "File not found"
            });
        }

        const file = result.rows[0];

        // File exists but belongs to another user
        const ownerCheck = await pool.query(
            `SELECT id
             FROM files
             WHERE id = $1
             AND owner_id = $2`,
            [fileId, req.user.id]
        );

        if (ownerCheck.rows.length === 0) {
            return res.status(403).json({
                message: "You do not have access to this file"
            });
        }

        res.json({
            file: file
        });

    } catch (error) {
        console.error("Single file error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
});


// ======================================
// GET /files/:id/download
// Download a user's own file
// ======================================
router.get(
    "/files/:id/download",
    authenticateToken,
    async (req, res) => {
        try {
            const fileId = Number(req.params.id);

            if (!Number.isInteger(fileId)) {
                return res.status(400).json({
                    message: "Invalid file ID"
                });
            }

            // Get the file AND its owner
            const result = await pool.query(
                `SELECT id, owner_id, filename, file_path
                 FROM files
                 WHERE id = $1`,
                [fileId]
            );

            // File doesn't exist
            if (result.rows.length === 0) {
                return res.status(404).json({
                    message: "File not found"
                });
            }

            const file = result.rows[0];

            // File exists but belongs to another user
            if (file.owner_id !== req.user.id) {
                return res.status(403).json({
                    message: "You do not have access to this file"
                });
            }

            // Check that physical file exists
            const absolutePath = path.resolve(file.file_path);

            if (!fs.existsSync(absolutePath)) {
                return res.status(404).json({
                    message: "File not found on server"
                });
            }

            res.download(
                absolutePath,
                file.filename
            );

        } catch (error) {
            console.error("Download error:", error);

            res.status(500).json({
                message: "Internal server error"
            });
        }
    }
);


module.exports = router;