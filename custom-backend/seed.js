const fs = require("fs");
const path = require("path");
const bcrypt = require("bcrypt");
const pool = require("./src/db");

const users = [
    {
        email: "alice@example.com",
        password: "Password123!",
        name: "Alice"
    },
    {
        email: "bob@example.com",
        password: "Password123!",
        name: "Bob"
    },
    {
        email: "carol@example.com",
        password: "Password123!",
        name: "Carol"
    }
];

async function seed() {
    try {
        const storageDir = path.join(__dirname, "storage");

        if (!fs.existsSync(storageDir)) {
            fs.mkdirSync(storageDir);
        }

        for (const userData of users) {

            const passwordHash = await bcrypt.hash(
                userData.password,
                12
            );

            const userResult = await pool.query(
                `INSERT INTO users
                 (email, password_hash, name)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (email)
                 DO UPDATE SET name = EXCLUDED.name
                 RETURNING id, email`,
                [
                    userData.email,
                    passwordHash,
                    userData.name
                ]
            );

            const user = userResult.rows[0];

            console.log(
                `User ready: ${user.email} (ID ${user.id})`
            );

            for (let i = 1; i <= 2; i++) {

                const filename =
                    `${userData.name.toLowerCase()}-file-${i}.txt`;

                const filePath =
                    path.join(storageDir, filename);

                fs.writeFileSync(
                    filePath,
                    `This is ${userData.name}'s sample file ${i}.\n`
                );

                const existingFile = await pool.query(
                    `SELECT id
                     FROM files
                     WHERE owner_id = $1
                     AND filename = $2`,
                    [user.id, filename]
                );

                if (existingFile.rows.length === 0) {
                    await pool.query(
                        `INSERT INTO files
                         (owner_id, filename, file_path)
                         VALUES ($1, $2, $3)`,
                        [
                            user.id,
                            filename,
                            filePath
                        ]
                    );
                }
            }
        }

        console.log("Seeding completed successfully.");

    } catch (error) {
        console.error("Seeding failed:", error);
    } finally {
        await pool.end();
    }
}

seed();