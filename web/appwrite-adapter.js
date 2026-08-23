/*
 * Appwrite adapter for the provided Auth Test Client.
 *
 * IMPORTANT:
 * - No Appwrite API key is used in the browser.
 * - Authentication is handled by Appwrite Account sessions.
 * - User/profile and file access are restricted using Appwrite row/file permissions.
 */

(function () {
    "use strict";

    // ------------------------------------------------------------
    // Appwrite configuration
    // ------------------------------------------------------------

    const ENDPOINT = "https://nyc.cloud.appwrite.io/v1";
    const PROJECT_ID = "6a8a07410021725d0ef6";

    const DATABASE_ID = "secure_login_db";
    const USERS_TABLE_ID = "users";
    const FILES_TABLE_ID = "files";
    const BUCKET_ID = "user-files";


    // ------------------------------------------------------------
    // Appwrite clients
    // ------------------------------------------------------------

    const client = new Appwrite.Client();

    client
        .setEndpoint(ENDPOINT)
        .setProject(PROJECT_ID);

    const account = new Appwrite.Account(client);
    const tablesDB = new Appwrite.TablesDB(client);
    const storage = new Appwrite.Storage(client);


    // ------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------

    function output(label, data) {
        const element = document.getElementById("output");

        element.textContent =
            label +
            "\n\n" +
            (
                typeof data === "string"
                    ? data
                    : JSON.stringify(data, null, 2)
            );
    }


    function success(status, body) {
        return {
            status: status,
            body: body
        };
    }


    function failure(error, fallbackStatus = 400) {

        console.error("Appwrite error:", error);

        const status =
            error && error.code
                ? error.code
                : fallbackStatus;

        return {
            status: status,
            body: {
                error:
                    error && error.message
                        ? error.message
                        : "Request failed"
            }
        };
    }


    async function currentUser() {
        return await account.get();
    }


    // ------------------------------------------------------------
    // REGISTER
    // ------------------------------------------------------------

    async function appwriteRegister() {

        const email =
            document.getElementById("regEmail").value.trim();

        const password =
            document.getElementById("regPassword").value;

        if (!email || !password) {
            output("POST /register", {
                status: 400,
                body: {
                    error: "Email and password are required"
                }
            });

            return;
        }

        try {

            // Create Appwrite authentication account
            const user = await account.create(
                Appwrite.ID.unique(),
                email,
                password
            );
            await account.createEmailPasswordSession(email, password);
            // Create our application profile
            //
            // The authenticated user's ID is used as the
            // document/row ID and userId.
            try {

                await tablesDB.createRow(
                    DATABASE_ID,
                    USERS_TABLE_ID,
                    user.$id,
                    {
                        userId: user.$id,
                        name: email.split("@")[0],
                        email: email
                    },
                    [
                        Appwrite.Permission.read(
                            Appwrite.Role.user(user.$id)
                        ),
                        Appwrite.Permission.update(
                            Appwrite.Role.user(user.$id)
                        )
                    ]
                );

            } catch (profileError) {

                console.warn(
                    "Profile creation failed:",
                    profileError
                );

                // Authentication account exists even if the
                // optional profile creation failed.
            }

            output(
                "POST /register",
                success(201, {
                    message: "Registration successful",
                    user: {
                        id: user.$id,
                        email: user.email
                    }
                })
            );

        } catch (error) {

            output(
                "POST /register",
                failure(error)
            );
        }
    }


    // ------------------------------------------------------------
    // LOGIN
    // ------------------------------------------------------------

    async function appwriteLogin() {

        const email =
            document.getElementById("loginEmail").value.trim();

        const password =
            document.getElementById("loginPassword").value;

        if (!email || !password) {

            output("POST /login", {
                status: 400,
                body: {
                    error: "Email and password are required"
                }
            });

            return;
        }

        try {

            /*
             * Appwrite creates a server-managed authentication
             * session here.
             */
            const session =
                await account.createEmailPasswordSession(
                    email,
                    password
                );

            output(
                "POST /login",
                success(200, {
                    message: "Login successful",
                    session: {
                        id: session.$id,
                        userId: session.userId,
                        expire: session.expire
                    }
                })
            );

        } catch (error) {

            /*
             * Do not expose whether the email exists.
             */
            output(
                "POST /login",
                {
                    status: 401,
                    body: {
                        error: "Invalid email or password"
                    }
                }
            );
        }
    }


    // ------------------------------------------------------------
    // LOGOUT
    // ------------------------------------------------------------

    async function appwriteLogout() {

        try {

            /*
             * This destroys the current Appwrite session
             * server-side.
             */
            await account.deleteSession("current");

            output(
                "POST /logout",
                success(200, {
                    message: "Logout successful"
                })
            );

        } catch (error) {

            output(
                "POST /logout",
                failure(error, 401)
            );
        }
    }


    // ------------------------------------------------------------
    // GET /me
    // ------------------------------------------------------------

    async function appwriteGetMe() {

        try {

            // Never trust a user-supplied ID.
            const user = await currentUser();

            /*
             * The authenticated Appwrite user's ID is used
             * to find their profile.
             */
            const result = await tablesDB.listRows(
                DATABASE_ID,
                USERS_TABLE_ID,
                [
                    Appwrite.Query.equal(
                        "userId",
                        user.$id
                    ),
                    Appwrite.Query.limit(1)
                ]
            );

            if (!result.rows || result.rows.length === 0) {

                output(
                    "GET /me",
                    {
                        status: 404,
                        body: {
                            error: "Profile not found"
                        }
                    }
                );

                return;
            }

            const profile = result.rows[0];

            output(
                "GET /me",
                success(200, {
                    id: user.$id,
                    name: profile.name,
                    email: profile.email
                })
            );

        } catch (error) {

            output(
                "GET /me",
                failure(error, 401)
            );
        }
    }


    // ------------------------------------------------------------
    // GET /files
    // ------------------------------------------------------------

    async function appwriteGetFiles() {

        try {

            const user = await currentUser();

            /*
             * We filter using the authenticated user's ID.
             *
             * Appwrite row permissions provide an additional
             * access-control layer.
             */
            const result = await tablesDB.listRows(
                DATABASE_ID,
                FILES_TABLE_ID,
                [
                    Appwrite.Query.equal(
                        "userId",
                        user.$id
                    )
                ]
            );

            output(
                "GET /files",
                success(200, {
                    files: result.rows.map(function (row) {
                        return {
                            id: row.$id,
                            fileId: row.fileId,
                            name: row.name,
                            bucketId: row.bucketId,
                            createdAt: row.$createdAt
                        };
                    })
                })
            );

        } catch (error) {

            output(
                "GET /files",
                failure(error, 401)
            );
        }
    }


    // ------------------------------------------------------------
    // GET /files/:id
    // ------------------------------------------------------------

    async function appwriteGetFileById() {

        const rowId =
            document.getElementById("fileId").value.trim();

        if (!rowId) {

            output(
                "GET /files/:id",
                {
                    status: 400,
                    body: {
                        error: "File ID is required"
                    }
                }
            );

            return;
        }

        try {

            const user = await currentUser();

            /*
             * First retrieve the row.
             *
             * Appwrite permissions prevent another user's
             * row from being readable.
             */
            const row = await tablesDB.getRow(
                DATABASE_ID,
                FILES_TABLE_ID,
                rowId
            );

            /*
             * Defense in depth:
             *
             * Even if the row becomes readable through a
             * future permission configuration, explicitly
             * verify ownership before returning it.
             */
            if (row.userId !== user.$id) {

                output(
                    "GET /files/" + rowId,
                    {
                        status: 403,
                        body: {
                            error: "You do not have access to this file"
                        }
                    }
                );

                return;
            }

            output(
                "GET /files/" + rowId,
                success(200, {
                    id: row.$id,
                    fileId: row.fileId,
                    name: row.name,
                    bucketId: row.bucketId,
                    userId: row.userId,
                    createdAt: row.$createdAt
                })
            );

        } catch (error) {

            /*
             * Appwrite intentionally hides resources that the
             * current user cannot read. Therefore an unauthorized
             * row may appear as a not-found response.
             */
            output(
                "GET /files/" + rowId,
                {
                    status: error.code === 404 ? 404 : 403,
                    body: {
                        error:
                            error.code === 404
                                ? "File not found or inaccessible"
                                : "You do not have access to this file"
                    }
                }
            );
        }
    }


    // ------------------------------------------------------------
    // DOWNLOAD /files/:id/download
    // ------------------------------------------------------------

    async function appwriteDownloadFileById() {

        const rowId =
            document.getElementById("fileId").value.trim();

        if (!rowId) {

            output(
                "GET /files/" + rowId + "/download",
                {
                    status: 400,
                    body: {
                        error: "File ID is required"
                    }
                }
            );

            return;
        }

        try {

            const user = await currentUser();

            /*
             * Retrieve metadata first.
             */
            const row = await tablesDB.getRow(
                DATABASE_ID,
                FILES_TABLE_ID,
                rowId
            );

            /*
             * Explicit ownership check.
             */
            if (row.userId !== user.$id) {

                output(
                    "GET /files/" + rowId + "/download",
                    {
                        status: 403,
                        body: {
                            error:
                                "You do not have access to this file"
                        }
                    }
                );

                return;
            }

            /*
             * Appwrite Storage enforces the file's own
             * read permission as another security layer.
             *
             * getFileDownload() returns the file content.
             */
            const data = await storage.getFileDownload(
                row.bucketId,
                row.fileId
            );

            const blob = new Blob(
                [data],
                { type: "application/octet-stream" }
            );

            const url =
                URL.createObjectURL(blob);

            const a =
                document.createElement("a");

            a.href = url;
            a.download = row.name;

            document.body.appendChild(a);
            a.click();
            a.remove();

            setTimeout(function () {
                URL.revokeObjectURL(url);
            }, 1000);

            output(
                "GET /files/" + rowId + "/download",
                success(200, {
                    message: "File download triggered",
                    file: row.name
                })
            );

        } catch (error) {

            output(
                "GET /files/" + rowId + "/download",
                {
                    status: error.code === 404 ? 404 : 403,
                    body: {
                        error:
                            error.code === 404
                                ? "File not found or inaccessible"
                                : "You do not have access to this file"
                    }
                }
            );
        }
    }


    // ------------------------------------------------------------
    // Replace the test client's functions
    // ------------------------------------------------------------

    /*
     * index.html defines its own functions after this script.
     * Therefore we wait until the page has loaded and then
     * replace those functions with the Appwrite implementations.
     */
    window.addEventListener("DOMContentLoaded", function () {

        window.doRegister = appwriteRegister;
        window.doLogin = appwriteLogin;
        window.doLogout = appwriteLogout;

        window.getMe = appwriteGetMe;
        window.getFiles = appwriteGetFiles;
        window.getFileById = appwriteGetFileById;
        window.downloadFileById = appwriteDownloadFileById;

        console.log(
            "✓ Appwrite adapter initialized"
        );
    });

})();