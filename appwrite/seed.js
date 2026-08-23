require("dotenv").config();

const {
    Client,
    Users,
    TablesDB,
    Storage,
    ID,
    Permission,
    Role,
    Query,
    
} = require("node-appwrite");
const {InputFile}=require("node-appwrite/file");
const fs = require("fs");
const path = require("path");

const {
    APPWRITE_ENDPOINT,
    APPWRITE_PROJECT_ID,
    APPWRITE_API_KEY,
    APPWRITE_DATABASE_ID,
    APPWRITE_USERS_TABLE_ID,
    APPWRITE_FILES_TABLE_ID,
    APPWRITE_BUCKET_ID,
} = process.env;


// --------------------------------------------------
// Appwrite client
// --------------------------------------------------

const client = new Client()
    .setEndpoint(APPWRITE_ENDPOINT)
    .setProject(APPWRITE_PROJECT_ID)
    .setKey(APPWRITE_API_KEY);

const users = new Users(client);
const tablesDB = new TablesDB(client);
const storage = new Storage(client);


// --------------------------------------------------
// Test users
// --------------------------------------------------

const seedUsers = [
    {
        name: "Vishal",
        email: "vishal@example.com",
        password: "Password123!",
        files: [
            {
                name: "vishal-document.txt",
                content: "This is Vishal's private document."
            },
            {
                name: "vishal-notes.txt",
                content: "Private notes belonging to Vishal."
            }
        ]
    },

    {
        name: "Amit",
        email: "amit@example.com",
        password: "Password123!",
        files: [
            {
                name: "amit-document.txt",
                content: "This is Amit's private document."
            },
            {
                name: "amit-notes.txt",
                content: "Private notes belonging to Amit."
            }
        ]
    },

    {
        name: "Dheeraj",
        email: "dheeraj@example.com",
        password: "Password123!",
        files: [
            {
                name: "dheeraj-document.txt",
                content: "This is Dheeraj's private document."
            },
            {
                name: "dheeraj-notes.txt",
                content: "Private notes belonging to Dheeraj."
            }
        ]
    }
];


// --------------------------------------------------
// Permissions
// --------------------------------------------------

function permissionsFor(userId) {

    return [
        Permission.read(Role.user(userId)),
        Permission.update(Role.user(userId)),
        Permission.delete(Role.user(userId))
    ];
}


// --------------------------------------------------
// Temporary file
// --------------------------------------------------

function createTempFile(name, content) {

    const dir = path.join(__dirname, "tmp");

    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    const filePath = path.join(dir, name);

    fs.writeFileSync(filePath, content, "utf8");

    return filePath;
}


// --------------------------------------------------
// Main
// --------------------------------------------------

async function main() {

    console.log("Starting Appwrite seed...\n");

    for (const seedUser of seedUsers) {

        console.log(`Creating user: ${seedUser.name}`);

        let user;

        // --------------------------------------------------
        // Authentication user
        // --------------------------------------------------

        try {

            user = await users.create(
                ID.unique(),
                seedUser.email,
                undefined,
                seedUser.password,
                seedUser.name
            );

            console.log(`✓ Auth user created: ${user.$id}`);

        } catch (error) {

            console.log(
                `User already exists or could not be created: ${error.message}`
            );

            const existing = await users.list([
                Query.equal("email", seedUser.email)
            ]);

            if (existing.users.length === 0) {
                throw error;
            }

            user = existing.users[0];

            console.log(`✓ Using existing user: ${user.$id}`);
        }


        // --------------------------------------------------
        // Profile
        // --------------------------------------------------

        try {

            await tablesDB.createRow(
                APPWRITE_DATABASE_ID,
                APPWRITE_USERS_TABLE_ID,
                user.$id,
                {
                    userId: user.$id,
                    name: seedUser.name,
                    email: seedUser.email
                },
                permissionsFor(user.$id)
            );

            console.log("✓ Profile row created");

        } catch (error) {

            if (
                error.message.includes("already exists")
            ) {
                console.log("✓ Profile already exists");
            } else {
                throw error;
            }
        }


        // --------------------------------------------------
        // Files
        // --------------------------------------------------

        for (const seedFile of seedUser.files) {

            const fileId = ID.unique();

            const tempPath = createTempFile(
                seedFile.name,
                seedFile.content
            );

            try {

                // Upload actual file
                await storage.createFile(
                    APPWRITE_BUCKET_ID,
                    fileId,
                    InputFile.fromPath(
                        tempPath,
                        seedFile.name
                    ),
                    permissionsFor(user.$id)
                );

                console.log(
                    `✓ Uploaded: ${seedFile.name}`
                );


                // Create database metadata
                await tablesDB.createRow(
                    APPWRITE_DATABASE_ID,
                    APPWRITE_FILES_TABLE_ID,
                    ID.unique(),
                    {
                        userId: user.$id,
                        fileId: fileId,
                        name: seedFile.name,
                        bucketId: APPWRITE_BUCKET_ID
                    },
                    permissionsFor(user.$id)
                );

                console.log(
                    `✓ Metadata created: ${seedFile.name}`
                );

            } catch (error) {

                console.error(
                    `✗ Failed ${seedFile.name}: ${error.message}`
                );

            } finally {

                if (fs.existsSync(tempPath)) {
                    fs.unlinkSync(tempPath);
                }
            }
        }

        console.log("");
    }


    console.log("================================");
    console.log("Appwrite seed completed.");
    console.log("================================");
}


main().catch(error => {

    console.error("\nSeed failed:");
    console.error(error);

    process.exit(1);
});