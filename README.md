# Secure Login System

A user authentication and per-user file storage system implemented **two ways**, for comparison:

1. **Custom backend** — Node.js / Express / PostgreSQL / JWT
2. **Appwrite backend** — Appwrite Cloud (Auth, TablesDB, Storage), called directly from the browser via the Appwrite Web SDK

Both backends are exercised through the same static test client (`web/index.html`), which talks to whichever backend is currently wired up (see "Switching between backends" below).

---

## Project structure

```
secure-login-system/
├── custom-backend/       # Express + PostgreSQL + JWT backend
│   ├── src/
│   │   ├── server.js
│   │   ├── db.js
│   │   ├── routes/
│   │   │   ├── auth.js
│   │   │   ├── users.js
│   │   │   └── files.js
│   │   └── middleware/
│   │       └── auth.js
│   ├── storage/           # uploaded/seeded files live here on disk
│   ├── init-db.js         # creates tables
│   ├── seed.js             # seeds 3 test users + their files
│   ├── .env
│   └── package.json
│
├── appwrite/               # Node seed script for Appwrite (uses a server API key)
│   ├── seed.js
│   ├── .env
│   └── package.json
│
└── web/                     # Shared test client (used against BOTH backends)
    ├── index.html
    └── appwrite-adapter.js
```

---

## Setup instructions

### 1. Custom backend (Express + PostgreSQL + JWT)

**Requirements:** Node.js, PostgreSQL running locally.

```bash
cd custom-backend
npm install
```

Create the database once (via `psql` or pgAdmin):

```sql
During installing postgre: username: postgres
                           password:YOUR_PASSWORD
                           port:5432
CREATE DATABASE secure_login;

```

Create tables in the database using node:

```bash
node init-db.js
```

Seed 3 test users (Alice, Bob, Carol) with sample files:

```bash
npm run seed
```

Start the server:

```bash
npm run dev
```

Server runs at `http://localhost:3000`.

#### `.env.example`

```env
PORT=3000

DATABASE_URL=postgresql://postgres:your_password@localhost:5432/secure_login

JWT_SECRET=replace_this_with_a_long_random_secret
JWT_EXPIRES_IN=30m
```

**Seeded test users:** `alice@example.com`, `bob@example.com`, `carol@example.com` — all with password `Password123!`.

---

### 2. Appwrite backend

**Requirements:** an Appwrite Cloud project (or self-hosted instance) with:

- A database containing a `users` table and a `files` table, both with **Row/Document Security enabled**
- A storage bucket with **File Security enabled**
- Table-level permission: `Create` → role `Users` on both tables (and the bucket)
- A **Web platform** registered for whatever origin you serve `web/` from (e.g. `localhost`)

Seeding (server-side, uses an API key — never exposed to the browser):

```bash
cd appwrite
npm install
npm run seed
```

This creates 3 test users (Vishal, Amit, Dheeraj) plus their profile rows and sample files, using an admin API key that bypasses permission checks — mirroring how you'd bootstrap production data via CI/an admin script.

#### `.env.example`

```env
APPWRITE_ENDPOINT=https://<region>.cloud.appwrite.io/v1
APPWRITE_PROJECT_ID=your_project_id
APPWRITE_API_KEY=your_server_api_key

APPWRITE_DATABASE_ID=secure_login_db
APPWRITE_USERS_TABLE_ID=users
APPWRITE_FILES_TABLE_ID=files
APPWRITE_BUCKET_ID=user-files
```

**Seeded test users:** `vishal@example.com`, `amit@example.com`, `dheeraj@example.com` — all with password `Password123!`.

---

### 3. Test client

```bash
cd web
python -m http.server 5500
```

Open `http://localhost:5500`. The page includes Register / Login / Logout / `GET /me` / `GET /files` / `GET /files/:id` / download actions.

#### Switching between backends

The page has "Backend mode" radio buttons, but they are **cosmetic only** — they don't gate any logic. What actually determines the active backend is which `<script>` tags are loaded in `index.html`:

- **Appwrite mode (default, wired up):** keep these active —
  ```html
  <script src="https://cdn.jsdelivr.net/npm/appwrite@21"></script>
  <script src="appwrite-adapter.js"></script>
  ```
  `appwrite-adapter.js` overwrites the page's `doRegister`/`doLogin`/etc. functions on `DOMContentLoaded`, so as long as it loads without error, it "wins" over the inline stub functions.

- **Custom backend mode:** comment out the two Appwrite `<script>` tags above. This leaves the inline stub functions (which call `fetch(baseUrl + path)`) as the only implementation, hitting `http://localhost:3000` from the "Base URL" field. Make sure `custom-backend`'s server is running.

This was a conscious tradeoff during development — the test client was provided as a fixed harness ("do not build a new GUI"), so backend switching is done by toggling script includes rather than modifying the shared HTML/JS logic.

---

## JWT vs. session-based authentication — reasoning

The two backends intentionally use **different auth models**, which was useful for comparing them directly:

| | Custom backend | Appwrite |
|---|---|---|
| Mechanism | Stateless JWT, sent as `Authorization: Bearer <token>` | Server-managed session, stored as an httpOnly cookie |
| Where identity lives | Encoded in the token itself (`userId`, `email`, `jti`), signed with `JWT_SECRET` | Opaque session ID; server looks up the session server-side |
| Expiry | `JWT_EXPIRES_IN` (30 min), enforced by the token's own `exp` claim | Configured server-side in Appwrite, session refreshed/managed by Appwrite |
| Revocation | Requires an explicit **denylist** (see `revoked_tokens` table) — see logout section below | Native: deleting the session server-side immediately invalidates it |
| XSS exposure | Token is visible to JS (stored in a page input/variable) — vulnerable if XSS occurs | httpOnly cookie — inaccessible to JS, meaningfully reduces token-theft risk via XSS |
| CSRF exposure | Low risk (no ambient credential sent automatically) since the token must be explicitly attached to each request | Cookie-based sessions are ambient credentials — CSRF protections matter more (Appwrite's session cookies use `SameSite` attributes to mitigate this) |
| Horizontal scaling | Easy — any server instance can verify a JWT with just the shared secret, no shared session store needed | Requires the Appwrite server(s) to share session state (Appwrite handles this internally) |

**Why JWT for the custom backend:** it's the more common approach to *teach and demonstrate* — it makes the auth flow fully transparent (you can decode the token, see exactly what claims exist, and reason about expiry), and it avoids needing server-side session storage for a small demo API. The tradeoff is that revocation isn't free — a JWT is valid until it expires, unless the server explicitly tracks revoked tokens.

**Why Appwrite's session model is arguably safer for real apps:** with `httpOnly` cookies, the token is never touchable by client-side JavaScript, closing off a whole class of token-exfiltration attacks. Logout is also a true "invalidate now" instead of "wait for expiry or check a denylist."

---

## How logout is implemented under the hood

**Custom backend:** JWTs are stateless, so simply "forgetting" the token client-side doesn't actually invalidate it — anyone who captured the token before logout could keep using it until it naturally expires. To close that gap, `POST /logout`:

1. Verifies the token is well-formed and reads its `jti` (a unique token ID) and `exp` claim.
2. Inserts `(jti, expires_at)` into a `revoked_tokens` table.
3. Any subsequent request presenting that same `jti` should be checked against this table by the auth middleware and rejected, even though the JWT signature itself is still technically valid until expiry.
4. The row can be safely garbage-collected after `expires_at` passes, since the token would be rejected on expiry alone at that point.

This is the standard pattern for adding real revocation to otherwise-stateless JWTs — a minimal denylist, rather than moving to full server-side sessions.

**Appwrite:** `account.deleteSession("current")` tells Appwrite's server to delete that session record outright. The next request using that session's cookie fails authentication immediately — no denylist needed, because the session was server-tracked from the start.

---

## How user data isolation is enforced

Both backends enforce isolation at **two layers**: query-time filtering (convenience/correctness) and a hard enforcement layer that holds even if the query-time filter were ever removed or buggy (defense in depth).

**Custom backend:**
- Every protected route reads `req.user.id` from the verified JWT (never a client-supplied ID).
- All queries are scoped with `WHERE owner_id = $1` / `WHERE owner_id = req.user.id` using that server-derived ID.
- The `files.owner_id` column has a `REFERENCES users(id) ON DELETE CASCADE` foreign key, so orphaned file rows can't outlive their owner.
- There's no row-level security at the database layer — isolation is enforced entirely in application code. This is the weaker of the two designs: a bug in a route handler (e.g. forgetting the `WHERE` clause) would leak data with no second layer to catch it.

**Appwrite:**
- **Document/Row Security** is enabled on both tables, and **File Security** on the bucket. Each row/file also carries explicit per-resource permissions (`Permission.read(Role.user(userId))`, etc.) set at creation time.
- This means Appwrite enforces ownership **at the database/storage engine level**, independent of application code — even if a query forgot to filter by `userId`, Appwrite would still refuse to return another user's row or file to a session that doesn't own it.
- The client code adds a second, defense-in-depth check anyway: after fetching a row by ID, it explicitly compares `row.userId !== user.$id` and returns 403 if they don't match, even though Appwrite's permissions should already prevent that row from being readable in the first place. This protects against future misconfiguration (e.g. someone accidentally loosening table-level Read permissions later).
- Table-level permissions are intentionally minimal (`Create` for role `Users` only) — Read/Update/Delete are *not* granted at the table level, so isolation relies on the per-row permissions rather than a broad "any user can read any row" rule.

---

## What Appwrite handled automatically vs. what was configured manually

**Handled automatically by Appwrite:**
- Password hashing and storage (never touched directly)
- Session issuance, cookie management, and expiry
- CORS handling once a Web platform is registered
- Rate limiting / abuse protection on auth endpoints (login/register)
- Enforcement of row/file-level permissions at the database and storage engine level
- SDK-level ID generation (`ID.unique()`) and typed query building

**Configured manually:**
- Database, tables, and their attributes/schema
- Enabling Document/Row Security and File Security (off by default)
- Table-level and per-row/per-file permissions (`Create` for `Role.users()`, `read`/`update` for `Role.user(userId)`)
- Registering the Web platform (origin) so browser calls aren't blocked by CORS
- The extra defense-in-depth ownership check in `appwrite-adapter.js` after fetching a row
- Explicitly starting a session after `account.create()`, since account creation does **not** log the user in automatically
- Correct SDK version pinning (an outdated SDK build silently lacked the `TablesDB` class used by this project)

---

## What I would improve given more time

- **Custom backend:**
  - Add refresh tokens (short-lived access token + longer-lived refresh token) instead of a single 30-minute JWT with no renewal path.
  - Enforce `name` validation consistently — the register route currently has dead fallback logic for a missing `name` that never runs because validation rejects the request first.
  - Move file storage off local disk to object storage (e.g. S3-compatible) for durability and horizontal scaling.
  - Add automated cleanup of expired rows in `revoked_tokens`.
  - Add integration tests for the isolation guarantees (attempt cross-user reads and assert 403/404).

- **Appwrite backend:**
  - Reconcile the test client's hardcoded quick-fill users (`alice`/`bob`/`carol`) with Appwrite's actual seeded users (`vishal`/`amit`/`dheeraj`) — currently a source of confusing "empty results" during manual testing.
  - Make the "Backend mode" radio buttons actually functional (dynamically load/unload the Appwrite scripts and swap function implementations) rather than relying on manually commenting out `<script>` tags.
  - Add environment-driven config to `appwrite-adapter.js` instead of hardcoded `DATABASE_ID`/`PROJECT_ID`/etc., so the same file can point at different projects without editing source.
  - Handle the third-party-cookie edge case for local development (e.g. via a custom domain/proxy for the Appwrite endpoint) rather than relying on users to loosen browser cookie settings.

- **General:**
  - Unify both flows behind a single, mode-aware test client instead of a shared HTML file with silently-overridden function names.
  - Add a shared password-strength policy across both backends (currently only the custom backend enforces a minimum length).
