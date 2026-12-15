# LoRaWAN Sensor Dashboard

Two separate apps in one repo:

```
sensors/
├── backend/                 Node.js API + MQTT + WebSocket + PostgreSQL
│   ├── src/
│   │   ├── server.js        entry point (start-up, shutdown)
│   │   ├── app.js           Express app (API routes, serves frontend/dist in production)
│   │   ├── config/          env.js (.env loading/validation), db.js (PostgreSQL pool)
│   │   ├── routes/          URL -> controller mapping (/api/...)
│   │   ├── controllers/     request handlers (nodes, gateways, downlinks, feed-data, dashboard, latest)
│   │   ├── services/        mqtt, websocket, uplink message handling, downlink status, device registry
│   │   ├── decoders/        payload decoders (chunked dataset, RAK5146)
│   │   ├── db/              schema.js (tables, created at start), helpers.js (SQL builders)
│   │   ├── models/          one module per table (SQL queries)
│   │   └── utils/           small helpers (EUI)
│   ├── scripts/import-backup.js  loads a JSON backup into PostgreSQL (npm run import-backup -- file.json)
│   ├── scripts/sender.js    test publisher (npm run sender -- chunk | batch | packed | probe | rak [--device <DevEUI>] [--application <Application ID>])
│   ├── certs/               MQTT CA certificate (ca.pem), not committed
│   └── .env.example
└── frontend/                React 19 + Vite 6 UI
    ├── index.html           entry page (loads src/main.jsx)
    ├── public/              static files copied as they are (e.g. a login photo)
    ├── vite.config.js       build + dev proxy: /api and /socket -> backend
    └── src/
        ├── main.jsx         entry
        ├── App.jsx          page switching + live WebSocket data
        ├── pages/           Dashboard, Gateway, Device Creation, Tabular, Graph, Payload view, Downlink, Task
        ├── components/
        │   ├── layout/      Sidebar, Navbar
        │   └── charts/      SimpleLineChart, PayloadSamples charts
        ├── utils/           payload.js
        └── styles/          tailwind.css (the only stylesheet: Tailwind + reset + animations)
```

## Setup

Needs **Node.js 18, 20 or 22+** (a Vite 6 requirement; check with `node --version`).

```bash
npm install                         # installs backend + frontend dependencies (Vite 6 and the React plugin are in package.json)
cp backend/.env.example backend/.env   # then fill in MQTT / PostgreSQL values
```

Needs **PostgreSQL 13 or newer** with the **TimescaleDB** extension (for example the `timescale/timescaledb` Docker image, or the TimescaleDB package for your PostgreSQL). Create an empty database and a user once, then put them in `DATABASE_URL` (`backend/.env`):

```bash
createdb sensors                    # or: CREATE DATABASE sensors; in psql
# DATABASE_URL=postgresql://sensors:PASSWORD@127.0.0.1:5432/sensors
```

The tables are created automatically at every start (`backend/src/db/schema.js`, all `CREATE ... IF NOT EXISTS`). For a managed server with TLS add `DATABASE_SSL=true` (or `no-verify` for a self-signed certificate).

### Tenant Keys (Settings > Tenant Keys)

ChirpStack shows an API key only once, so this tab keeps the keys of your tenants: create a tenant and an API key in the ChirpStack web UI, then enter **Tenant Name**, **Tenant ID** and **API Token** and press Save.

- The server first checks the token with ChirpStack (it must be accepted and be allowed to read that tenant's applications; a key of another tenant is refused). A refused token is never stored. The **API Key ID** is read from the token itself.
- The token is encrypted with **AES-256-GCM** and saved in the PostgreSQL table `tenant_credentials`. The key is `CREDENTIALS_ENCRYPTION_KEY` in `backend/.env` (64 hex characters; make one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Keep a copy: without it saved tokens cannot be read again. Each token is bound to its row, so a copied value does not decrypt elsewhere.
- The table lists name, Tenant ID, API Key ID and status. Tokens are hidden (`••••`); **Show** (hides itself after 30 s), **Hide** and **Copy** ask the server for that one token. You can add several tenants, edit them (a new token or a new Tenant ID is checked again), validate a saved token again, and delete it.
- Access: you must be logged in AND have unlocked the Settings tab with the password (the Settings lock); token requests are limited per user and logged by name only, never with the token. The encryption key and the ChirpStack connection token stay on the server: the browser only ever sees a token it asked for, and the check uses the key being saved, never the connection token of Settings > ChirpStack.
- These keys are not part of the Database Backup on purpose. Back up the table together with `CREDENTIALS_ENCRYPTION_KEY` (the table is useless without the key).
- API: `GET/POST /api/settings/tenant-credentials`, `PUT/DELETE .../:id`, `POST .../validate`, `POST .../:id/validate`, `GET .../:id/token`.

### TimescaleDB

The uplinks (`sensor_data`) are stored as a TimescaleDB **hypertable**: one chunk per week, split on the uplink time, so the dashboard charts and "latest per device" stay fast with millions of rows. The server does this itself at start (`CREATE EXTENSION IF NOT EXISTS timescaledb`, then `create_hypertable`; an existing table keeps its data). The database user must be allowed to create the extension, or an administrator runs `CREATE EXTENSION timescaledb;` once in the database.

| `.env` | Meaning |
|---|---|
| `TIMESCALEDB=auto` | (default) use TimescaleDB when the server has it, otherwise a plain table and a warning in the log |
| `TIMESCALEDB=true` | required: the server refuses to start without it |
| `TIMESCALEDB=false` | never use it |
| `TIMESCALE_COMPRESS_AFTER_DAYS=N` | compress chunks older than N days (0 = off, the default). Editing a device's DevEUI also edits its old uplinks, which a compressed chunk may refuse |

With TimescaleDB, `SENSOR_DATA_RETENTION_DAYS` is a database retention policy that drops whole weekly chunks, so the oldest data can stay up to a week longer than the setting. The Database Backup tab reports the hypertable's real size and row count.

### Moving from MongoDB

In the old version open **Settings > Database Backup**, download the backup as **JSON** (all four items), then in the new version:

```bash
npm run import-backup -- sensors-backup-20261209-103000.json
```

Gateways, devices (still linked to their gateway), the admin profile + theme and all received data are imported with new UUIDs (the import refuses a database that already has data unless you add `--allow-non-empty`). A backup never contains feed data, downlinks, topology drawings, the saved ChirpStack settings or the saved password, so enter those again.

## Development (two terminals)

```bash
npm run dev:backend      # http://localhost:3000  (API + WebSocket at /socket)
npm run dev:frontend     # http://localhost:5173  (open this one; Vite dev server with hot reload)
```

The dev server sends `/api` and `/socket` to the backend on `http://localhost:3000`; if the backend runs elsewhere, start the frontend with `BACKEND_URL=http://host:port npm run dev:frontend`.

## Web addresses (URLs)

Every screen has its own address, so a reload, a bookmark or a link opens the same screen. In development they start with `http://localhost:5173`, in production with the address of the server (`APP_URL`).

| Address | Screen |
|---|---|
| `/` , `/admin` | opens the dashboard (or the login page when signed out) |
| `/login`, `/forgot-password`, `/reset-password` | sign in, Forgot password, new password (from the e-mailed link) |
| `/admin/dashboard` | Dashboard |
| `/admin/companies` | Companies (company name + allocated network; add, edit, delete) |
<<<<<<< HEAD
| `/admin/digital-meters` | Digital Meters (meter name, meter ID, type, location, status; add, edit, delete; admin only) |
=======
>>>>>>> origin/main
| `/admin/gateway` | Gateway |
| `/admin/device-creation` | Device Creation |
| `/admin/device-profile` | Device Profile |
| `/admin/application` | Application (read-only list) |
| `/admin/tabular-view` | Tabular View |
| `/admin/tabular-view/<devEui>/history` , `.../latest` | Payload History / Payload Latest of one device (by DevEUI) |
| `/admin/graph-view` | Graph View |
| `/admin/downlink` | Downlink |
| `/admin/task` | Task |
| `/admin/analysis` | Analysis |

| `/manager/dashboard`, `/manager/tabular-view`, `/manager/graph-view`, `/manager/settings` | the four screens of a **manager** (Dashboard, Tabular View, Graph View, Settings) (also `/manager/tabular-view/<devEui>/history` , `.../latest`) |
| `/user/dashboard`, `/user/tabular-view`, `/user/graph-view`, `/user/settings` | the same four screens for a **user** (also `.../history` , `.../latest`) |

* Signed out on an `/admin/...` address: the login page is shown there and, after signing in, the same screen opens.
* Signed in on the address of another role (a manager opening `/admin/gateway`), the person is sent to their own dashboard.
* Any other address (for example `/admin/dashbord`) is a real `404` with a "Page not found" screen.
* The addresses are defined once in `frontend/src/utils/routes.js`; the server keeps the same list in `backend/src/config/routes.js` and `npm test` fails if the two differ. To add a screen, add it to both.
* The development server runs on port **5173** only (`strictPort`): if that port is busy it stops instead of moving to 5174, because the reset link (`APP_URL`) and bookmarks point to 5173.

## Roles: admin, manager, user

There are three kinds of sign-in. **Every one of them uses the same login page.**

| Role | Signs in with | Sees |
|---|---|---|
| Admin | `ADMIN_USERNAME` + password of `backend/.env` | every page of the sidebar (`/admin/...`) |
| Manager | the e-mail and password of a row of the **Managers** page | **Dashboard, Tabular View, Graph View, Settings** only (`/manager/...`) |
| User | the e-mail and password of a row of the **Users** page | **Dashboard, Tabular View, Graph View, Settings** only (`/user/...`) |

* After signing in, a manager lands on `/manager/dashboard` and a user on `/user/dashboard`; their sidebar has just those four items (Dashboard, Tabular View, Graph View, Settings, plus Logout); Settings has only their own **Profile** and **Theme Customizer** (Database Backup and Tenant Keys stay admin-only), and the top bar shows their own name.
* The limit is enforced **on the server**, not only by hiding the menu: a manager / user session may read only `/api/dashboard`, `/api/nodes` (the list), `/api/latest`, `/api/geo` and call their own `/api/preferences` (theme) and `/api/profile`; every other `/api` route answers `403`. The list is `backend/src/config/rolePermissions.js` (deny by default: a new route is admin-only until it is added there). The live feed (`/socket`) sends them the uplinks only, never the server log or the downlinks.
* The admin creates the people on the **Managers** and **Users** pages. Editing a password or e-mail, or deleting the person, ends their open sessions within seconds.
* Not done yet: managers and users see **all** devices and gateways, not only those of their company. **Forgot password** works for the admin only; for a manager / user the admin sets a new password on the Managers / Users page.

## Production (one server)

```bash
npm run build            # Vite builds frontend/dist
npm start                # backend serves the API and the built UI on http://localhost:3000
```

To look at the production build on its own first: `npm --prefix frontend run preview` (http://localhost:4173, also proxies `/api` and `/socket` to the backend).

## ChirpStack sync (optional)

When a gateway or device is created in the dashboard it can be created in ChirpStack at the same time.
Add these to `backend/.env`:

```
CHIRPSTACK_API_URL=http://YOUR_CHIRPSTACK_IP:8090   # the chirpstack-rest-api proxy, not the web UI port 8080
CHIRPSTACK_API_TOKEN=...                            # API key from the ChirpStack web UI
CHIRPSTACK_TENANT_ID=                               # optional, first tenant is used if empty
CHIRPSTACK_DEVICE_PROFILE_ID=                       # optional default device profile
# (the token and tenant are normally set by activating a saved tenant on the Topology page; the address is set here)
```

- Devices: the Application must already exist in ChirpStack (its ID is the "Application ID" in the form).
  Pick a Device Profile and enter the AppKey (OTAA) in the form.
- Create, edit and delete are all synced. Delete removes it from ChirpStack too (if it is already gone there, that is fine).
- Edit changes the name (and, for devices, the device profile and AppKey if you fill them in). Fields you leave empty stay as they are in ChirpStack.
- ChirpStack cannot change a device's DevEUI or Application, or a gateway's EUI, on an existing entry. If you edit one of those here, the entry is created again in ChirpStack and the old one removed.
- Device Profile page (sidebar, after Device Creation): the *Device Profile List* shows the profiles in ChirpStack. The small **+ Device Profile** button under the table opens a pop-up window to create a profile (name, description, region, MAC version, regional parameters, uplink interval, OTAA / Class-B / Class-C, payload codec); the orange pencil of a row opens the same window with that profile's values and saves the change to ChirpStack (fields the form does not show stay as they are). The red bin asks for confirmation and removes the profile from ChirpStack; ChirpStack refuses if devices still use it. Profiles are stored only in ChirpStack, not in the dashboard database. A new profile also appears in the Device Profile dropdown of Device Creation after the page is reloaded.
- Gateway Region ID: pick one of EU868, EU433, US915, AU915, AS923, IN865, KR920, CN470, RU864. ChirpStack gateways have no region field, so the choice is saved there as the gateway tag `region_id`.
- Leave the variables empty to turn the sync off.

## API

`/api/nodes`, `/api/gateways`, `/api/downlinks`, `/api/feed-data`, `/api/dashboard`, `/api/latest`, `/api/chirpstack/status`, `/api/device-profiles`
(unchanged from before). Live updates: WebSocket at `/socket`.

## Notifications

Success and error messages are shown as toast notifications (top right, closed by themselves after a few seconds or with the x) instead of browser alert boxes. Use `toast.success / error / warning / info` from `frontend/src/utils/toast.js`; `ToastContainer` is mounted once in `App.jsx`. 

## Pop-up windows

Delete confirmations and other pop-ups use styled windows instead of the browser's own boxes: `confirmDialog({ title, message, confirmText })` from `frontend/src/utils/confirm.js` returns a promise (true / false), and `components/common/Modal.jsx` is the general pop-up window (used for the Task page "Downlink data" popup). Esc or a click outside closes them; `ConfirmDialogHost` is mounted once in `App.jsx`.

## Chunked ADC datasets (STM32 node)

**ADC codec format (default, `CHUNK_FORMAT=adc`).** The node's `adc_codec.c` packets are decoded by `backend/src/decoders/adcCodecDecoder.js`. Every packet has a 4-byte header: byte 0 = `is_last` (bit 7), payload mode (bit 6: 0 = DELTA, 1 = RAW12) and `seq_id` (bits 5..0); bytes 1 to 3 = `start_idx` (12 bits) and `S0` (12 bits, the exact first sample). RAW12 packs the samples after S0 two in every 3 bytes (a last single sample takes 2 bytes). DELTA sends one signed byte per sample (value = previous + 2 x byte, clamped to 0..4095); `0x80` is an escape followed by the exact 12-bit value. Because every packet carries its own `start_idx`, packets may arrive in any order or twice. The burst is complete when the `is_last` packet and every sample before it have arrived (4096 samples = 29 RAW12 packets or about 19 DELTA packets). The node does not send the number of packets, so while a burst is arriving `totalChunks` is an estimate (`totalChunksEstimated: true`); once it is complete it is exact. A packet lost on the way leaves a gap: the burst is then saved as a `partial` whose `missingChunks` lists the missing sample ranges (e.g. `725-869`). **DELTA is not exactly lossless:** the node rounds each step to 2 counts, so rebuilt values are within 1 ADC count of the original (the same values the node tracks; the S0 of every packet is exact). The uplink FPort is `CHUNK_FPORT` (default 2); `CHUNK_ADC_SAMPLES` (default 4096) sets the burst size used for the estimate. Set `CHUNK_FORMAT=legacy` for the older format below. Run `node backend/test/adcCodec.test.js` (it contains a port of the firmware encoder) to check the decoder.

**Accelerometer node (FPort 20).** The accelerometer node sends the same adc_codec packets as above on `ACCEL_FPORT` (default 20), handled by `backend/src/decoders/accelDecoder.js`. One dataset is 4096 values in three axes one after the other: X = samples 0 to 1365, Y = 1366 to 2731, Z = 2732 to 4095 (1366 / 1366 / 1364 values). `mg = (value - 2048) x 1.953`, and `rmsPeak = round(RMS of the axis in mg x 1.4141)`, the formula of the node. The packets are collected per device like any chunked dataset (any order, duplicates allowed, an unfinished dataset is saved as `partial` after `CHUNK_PARTIAL_TIMEOUT_SECONDS`). A complete dataset is saved and broadcast with `decodedPayload.kind = "dataset"`, the 4096 `samples` and `decodedPayload.accelerometer = { unit: "mg", mgPerCount, axes: { x, y, z } }`, where every axis has `from`, `count`, `mg[]` and `rmsPeak`. A dataset that does not have exactly 4096 samples keeps its samples and a warning, without axes. Run `node backend/test/accelDecoder.test.js` to check it.

**Legacy format (`CHUNK_FORMAT=legacy`).** Uplinks of the chunked-dataset node start with a 3-byte header (type, total chunks, chunk number, 0-based). Types: `00` single and `01` batch (16-bit little-endian samples), `02` probe (DR test), `03` packed 12-bit dataset (two samples in every 3 bytes; 4096 samples per dataset). Chunks may arrive out of order or twice; the dataset completes when every chunk number has arrived. Settings in `backend/.env`: `CHUNK_DEVICE_EUIS` (extra DevEUIs), `CHUNK_FPORT` (default 2) and `CHUNK_PACK12_LAYOUT` (`msb` by default, which is what the node firmware's Pack12 sends; `lsb` is the other bit order). **Incomplete datasets:** if chunks are lost, the dataset never completes. It is then saved as its own row with `decodedPayload.kind = "partial"`, either when a new dataset starts first or when no chunk arrives for `CHUNK_PARTIAL_TIMEOUT_SECONDS` (default 120, `0` = off). A partial lists `receivedChunks`, `totalChunks` and `missingChunks`, and keeps the samples that did arrive in `partialSamples` with `stats` (min/max/avg). It has no `samples` or `avg` field on purpose, so it is never mistaken for a complete dataset, and it is saved but not broadcast to the live dashboard. Run `node backend/test/chunkDecoder.test.js` to check the decoder.

## Phones and small screens

At 768 px wide or less the layout switches to a phone layout (`hooks/useIsMobile.js` + the `max-[768px]:` variants on `<main>` in `frontend/src/App.jsx`): the sidebar becomes a slide-in menu opened with the menu button in the navbar (tap outside it or pick a page to close it), pages use the full width, two-column forms become one column, and wide tables scroll sideways. Pages are mounted inside `<main className="page-area">` in `App.jsx`; the phone rules apply to everything inside it.

## Applications (Topology page, Group box) and the Application page

Applications are managed from the **Group box** of the Topology page. The **Application** item of the sidebar (after Device Profile) is a **read-only list of all the applications** in ChirpStack: Name, Application ID (with Copy), Device (the eye shows the device name and Device EUI; the number is the device count) and Created, with a search box, Refresh and pages (5, 10, 25 or 50 rows). Nothing is added, edited or deleted there; that is done from the Group boxes. The gear of a Group box is replaced by two round buttons, a **+** (Add) and an **eye** (View). They also work while the canvas is locked. A Group has no gear now, so **right-click on a Group** opens its pop-up with **Edit Name** and **Remove** (double-click still removes it, as before).

- **+ (Add application):** opens the *Add application* pop-up with the *Name* field. **Create** adds the application in ChirpStack **and links it to that Group** (the Group keeps the application's ID, saved with the drawing). **Cancel**, the X, Esc or a click outside closes it without saving.
- **Eye (View applications):** opens the *Applications* pop-up with the applications **of that Group only**: the ones created with its own **+**. Another Group does not show them. The list has **Name**, **Application ID** (with a **Copy** button; that ID is the "Application ID" to enter in Device Creation), **Device**, **Created** and **Actions**, a search box, **Refresh** and pages (5, 10, 25 or 50 rows). There is no add button in the list: applications are added with the **+** of the Group.
- **Device column:** the eye shows the device name and Device EUI of every device in that application (each row has an Edit button that opens the device in Device Creation); the round **+** opens Device Creation with that application already chosen.
- **Actions:** **Edit** (orange) opens the application in the pop-up (the name can be changed) and saves it to ChirpStack. **Delete** (red) asks for confirmation and deletes the application in ChirpStack; ChirpStack deletes all devices of an application with it, so the devices of that application saved in the dashboard (and their saved feed data) are removed as well. If ChirpStack refuses the delete, nothing is removed in the dashboard.

Applications are stored in ChirpStack; the Group only remembers which ones it created (`data.applicationIds` in the saved topology). Applications created before this link existed are not shown by any Group; they are still in ChirpStack and in the Application ID dropdown of Device Creation. Deleting an application in the list also removes it from its Group. API: `GET` and `POST /api/applications` (needs `CHIRPSTACK_API_URL` and `CHIRPSTACK_API_TOKEN`), `GET`, `PUT` and `DELETE /api/applications/:id`. In Device Creation the **Application ID** is a dropdown of the ChirpStack applications (a text box when ChirpStack sync is off).

**Gateway List:** same layout as the table of the Applications pop-up. The table is never edited in place and has no scrollbar on normal screens. A small orange-outlined **+ Gateway** button in the centre under the table (green when the mouse is over it) opens a pop-up window with *Gateway Name*, *Gateway EUI*, *Destination IP*, *Port*, *Mode* and *Region ID*; **Create** adds the gateway (and in ChirpStack when the sync is on). The orange pencil of a row opens the same window with the gateway's values (*Edit gateway*), **Save** stores the change, and the red bin deletes after a confirmation. **Cancel**, Esc or a click outside closes the window without saving.

**Device Creation / Device List and Device Profile List:** same layout as the table of the Applications pop-up and the Gateway List: no tabs, a table without a scrollbar on normal screens (columns share the card width, long text wraps), a small orange-outlined **+ Device** / **+ Device Profile** button in the centre under the table (green when the mouse is over it), and a pop-up window for adding and editing. In Device List the window holds Device Name, Mode, the *Device identity and keys* box (Device EUI, Join EUI, Application Key and **Generate Key**), Application ID, Gateway and, when the ChirpStack sync is on, the Device Profile. The pencil of a row (and the **Edit** button in the device pop-up of the Application List) opens the same window with the device's values; the **+** of the Application List opens it with that application already chosen. **Cancel**, Esc or a click outside closes the window without saving.

## API design (IDs)

The whole project is ID based: devices point to their application, device profile and gateway by ID, and everything else points to a device by its `devEui`. Names are only for display. The full list of endpoints, the ID formats and the rules (reference checks, clean-up on delete) are in [`docs/API.md`](docs/API.md). Run all backend tests with `npm test` in `backend/`.

## Production checklist

Done in the code (settings in `backend/.env`, see `.env.example`):

* **Security headers** on every reply (nosniff, frame denial, referrer policy, HSTS behind HTTPS) and a **Content-Security-Policy** on the pages (`DISABLE_CSP=true` turns the CSP off if you need that).
* **Speed.** The browser downloads only what a screen needs: the login page is about 100 KB compressed, every other page loads the first time it is opened (the map, topology and spreadsheet reader come with their own page), and the small pages are fetched quietly in the background. The server compresses (gzip) pages and API answers and lets the browser keep the hashed files in `assets/` for a year (`backend/src/middleware/staticAssets.js`). Screens that refresh by themselves pause while their browser tab is hidden. The Dashboard / Location totals are shared for 5 seconds (`AGGREGATE_CACHE_MS`). Run `npm install` in `backend/` once (it adds `compression`).
* **Rate limit** on `/api`: `RATE_LIMIT_PER_MINUTE` (default 600 per IP, 0 = off). Behind nginx or a load balancer set `TRUST_PROXY=1`, otherwise every visitor looks like the proxy.
* **Errors are JSON** (invalid JSON body 400, too large 413, anything else 500 without a stack trace); the body limit is `JSON_BODY_LIMIT` (default 2mb).
* **WebSocket origin check**: only the site that serves the UI, localhost, and `ALLOWED_ORIGINS` can open the live connection.
* **Server log is no longer sent to the browsers** (it contained device data). Turn it back on only for debugging with `BROWSER_LOG_STREAM=true`. Uplink payloads are no longer written to the log by the broadcaster.
* **Data retention**: `SENSOR_DATA_RETENTION_DAYS` (e.g. 90) makes the server delete older uplinks automatically (a TimescaleDB retention policy, or once at start and then every hour on plain PostgreSQL). The default 0 keeps everything, so set it before going live; the choice is applied at every start.
* **Spreading factor** is only stored for LoRa uplinks (FSK has none).
* **`NODE_ENV=production`** makes unsafe settings stop the start instead of only warning: `AUTH_DISABLED=true`, or an `AUTH_SECRET` that is missing or shorter than 32 characters.
* **Health check**: `GET /api/health` (no login) answers 200 `{ status, database, mqtt, uptimeSeconds }`, or 503 when the database does not answer within 2 s. Point the load balancer, Docker `HEALTHCHECK`, systemd watchdog or uptime monitor at it.
* **Log out ends the session on the server** too: a copied cookie stops working at logout (the list of ended sessions is kept in memory, so after a restart an old cookie works again until it expires, at most `SESSION_HOURS`).
* **Live connection (WebSocket)**: browsers that stopped answering are dropped every 30 s, and the live feed closes when the login session ends (the page then shows the login).
* **Crashes and stops**: an error in an async API handler always answers 500 JSON (never a request that hangs); an uncaught exception is logged and the process stops so systemd / pm2 / Docker starts a clean one; a start that fails exits with code 1; SIGTERM stops in well under a second. Run the server under a process manager with automatic restart.
* **Node.js 20 or newer** is required (18 is end of life); **nodemailer** is on 10.x (6.x had published security advisories). `npm audit` reports 0 vulnerabilities in both folders.
* **xlsx** now comes from the SheetJS site (0.20.3). The npm copy (0.18.5) has known vulnerabilities (CVE-2023-30533, CVE-2024-22363) and is no longer updated there. For a build that does not depend on that site, download the `.tgz` into a `vendor/` folder and install it with `file:vendor/xlsx-0.20.3.tgz`.

Still to do before going live (the login is described in the next section):

* **HTTPS.** Terminate TLS in front of the app (nginx, Caddy, a load balancer) and use `mqtts://` for the MQTT broker if it is not on a private network.
* **Packed 12-bit samples** (packet type 3): the decoder now matches the node firmware (`msb`). If your `backend/.env` was copied from an older `.env.example` it may still contain `CHUNK_PACK12_LAYOUT=lsb`; change that line to `msb` or delete it. Then run one full dataset and compare a few samples with the node's serial dump.
* A production build and a click-through of every page, with the real database, MQTT broker and ChirpStack.
* **Backups of PostgreSQL** (`pg_dump` on a schedule, kept off the server) and a test restore. The Settings > Database Backup download is not a replacement: it has no restore and leaves out the password.
* **Uplinks while the backend is down are lost**: the MQTT subscription uses QoS 0 and a new session at every start. If that matters, a persistent session (fixed client ID, `clean: false`, QoS 1) plus duplicate filtering is the next step.
* **Monitoring**: watch `/api/health` and the log (failed logins, `🐢 Slow API`, `❌` lines).

## Login

The dashboard needs a login (page with the LoRaWAN illustration on the left, the sign-in form on the right; on narrow screens only the form). One user is set in `backend/.env`:

```
ADMIN_USERNAME=admin
ADMIN_PASSWORD_HASH=...      # make it with: cd backend && npm run hash-password
AUTH_SECRET=...              # long random value that signs the login cookie
SESSION_HOURS=12
```

* The password is stored as a scrypt hash. `ADMIN_PASSWORD` (plain text) works for a quick start but the server warns about it. The server **does not start** without a login setup; for development only, `AUTH_DISABLED=true` turns the login off.
* After a correct login the server sets a session cookie (HttpOnly, SameSite=Strict, Secure on HTTPS). Every `/api` route except `/api/auth/*` and the live WebSocket need that cookie; without it the API answers `401 Not logged in` and the app shows the login page again.
* 10 login attempts per 15 minutes per IP (`429` after that). Changing data from another website is refused (Origin check). Set `AUTH_SECRET`, otherwise everyone is logged out whenever the server restarts.
* Behind HTTPS (nginx, Caddy, a load balancer) also set `TRUST_PROXY=1`, so the cookie gets the Secure flag and the rate limit sees the real client IP.
* Logout is at the bottom of the sidebar, under a card with the signed-in user. The sidebar menu scrolls (with a thin scrollbar) when the window is too low for all items. API: `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` (see `docs/API.md`).
* The illustration is an SVG drawn in `frontend/src/components/auth/SensorsIllustration.jsx` (no image file, works offline). To use a photo instead, put it in `frontend/public/` and use an `<img>` in `LoginPage.jsx`.

### Network page (tenants and the ChirpStack connection)

**Network** is the second item of the sidebar, right after Dashboard (`/admin/network`). It has two tabs:

* **Tenants**: the tenants of ChirpStack (a tenant owns applications, device profiles and gateways). A list with the **Tenant Name**, **Tenant ID** (with a **Copy** button) and an **Active** column: a green tick marks the tenant the dashboard works with now. There is no **+ Tenant** button on the Network page any more; the **Add tenant / Edit tenant** page (`/admin/network/tenant/new` and `/admin/network/tenant/<id>`, shown in the top bar as Dashboard > Network > Add tenant); the trash icon deletes a tenant after a question (ChirpStack deletes everything inside the tenant with it). The tenant the dashboard works with cannot be deleted. Which tenant is used is chosen on the **Topology** page (dropdown of the tenants saved in **Settings > Tenant Keys**).
* **Add tenant / Edit tenant page**: the same fields as the tenant page of ChirpStack, in three tabs. **General**: Name (required), Description, the switches *Tenant can have gateways*, *Gateways are private (uplink)* and *Gateways are private (downlink)* (all off for a new tenant, with a **?** help text behind each label), *Max. gateway count* and *Max. device count* (both 0 for a new tenant, 0 = unlimited). **Tags**: key and value pairs (add and remove rows). **DevAddr prefixes**: optional parts of the DevAddr pool for the tenant's devices, written like `0000ff00/24` (8 hex characters, a slash and a length from 1 to 32; left empty, the global pool is used; ChirpStack itself refuses a prefix that is not part of its pool). A problem in the form opens the tab it is on and shows a message; **Create tenant** / **Save changes** saves to ChirpStack and returns to the list, **Cancel** returns without saving. A tenant that does not allow gateways cannot have gateways, so switch *Tenant can have gateways* on for a tenant the dashboard will use.
* **Active Details** (the second tab, earlier called ChirpStack): the connection at a glance, read only: Connected / Not connected (with the reason) / Sync is off, the REST API address, the tenant in use (and where it was set: activated tenant, `.env`, or "first tenant"), and the number of tenants, applications and device profiles.

**Tenants need an admin API key.** ChirpStack lists, creates, edits and deletes tenants only for an *admin* API key (in the ChirpStack web UI: **Network Server > API keys**), not for a key that belongs to one tenant (**Tenant > API keys**). A tenant key is refused with ChirpStack's "Unauthenticated" answer (`code 16`, empty message), the same answer as for a wrong key. The page detects it: with a tenant key it still shows the connection (the **ChirpStack** tab says "API key: it cannot manage tenants"), the Tenants tab shows a note. Create an admin key in ChirpStack, save it in Settings > Tenant Keys and activate it on the Topology page; applications, devices and gateways work with either kind of key. API: `GET` / `POST /api/tenants`, `GET` / `PUT` / `DELETE /api/tenants/:id`, `GET /api/network` (see `docs/API.md`).

### Topology page (Network > Group > Node builder)

**Topology** is the third item of the sidebar, right after Network (`/admin/topology`). It is a drawing board for the structure of an installation: boxes joined by arrows, built with [React Flow](https://reactflow.dev).

* **Pick the tenant** in the bar above the canvas. Every ChirpStack tenant has its own drawing; the dropdown shows the chosen tenant's name and whole ID, and its open list shows every tenant as two lines (the name, then the whole tenant ID) with a tick on the current one (mouse or keyboard: arrows, Home / End, Enter, Escape). The page opens on the tenant the dashboard works with (later on the one you chose last). Switching tenant saves the drawing you are leaving first. With an API key of one tenant only that tenant is listed; with ChirpStack sync off there is no tenant to choose and the page says so.
* **Add boxes** from the panel on the right: drag a **Network**, **Group** or **Node** onto the canvas, or click it (a click adds it in the middle of the canvas, which is how it works on a touch screen). The round button folds the panel to a narrow rail; on a phone the panel lies below the canvas.
* **Link them** by pulling from the dot at the bottom of a box to the dot at the top of another one. The rules: a **Network** links to **Groups**, a **Group** links to **Nodes**; a Group has exactly one Network above it and a Node belongs to exactly one Group (a Network may have many Groups, a Group many Nodes). Letting go on a box that refuses the arrow says why.
* **Zoom and move**: the controls at the bottom left of the canvas zoom in, zoom out and fit the whole drawing on screen (scroll or pinch also zoom, drag the background to move around). The lock button freezes the drawing: while it is on, boxes cannot be moved, linked, added, renamed or deleted, and **Clear** is off. Click it again to edit.
* **Rename** a box with a double-click (Enter saves, Escape cancels). **Delete** a box with the small x on it, or select a box or an arrow and press Delete.
* **Saved by itself** a moment after every change (the status in the top right corner says *Saving…* / *All changes saved*), also when you leave the page right away. The drawing of a tenant is shared by everyone who signs in. If the saved drawing cannot be loaded, the page says so and offers **Try again**, and nothing is saved until it has been loaded, so a failed load can never replace the stored drawing with an empty one. **Save** saves right away (it is greyed out when there is nothing to save), **Clear** empties the canvas (after a question). Both sit in the bar above the canvas, so nothing covers the drawing, and the box panel starts folded to give it more room (the round button opens it).
* The colours follow the theme chosen in Settings > Theme Customizer.
* The server checks the same rules as the page (`backend/src/services/topology.js`; at most 500 boxes, 1000 arrows, names of 1-100 characters), so a drawing that breaks them is refused with `422`. API: `GET` / `PUT /api/topology/:tenantId`, `GET /api/topology/:tenantId/tree` (see `docs/API.md`). The tree view returns the drawing as Network > Groups > Nodes, handy for other services. The drawings are stored in PostgreSQL (table `topologies`, one row per tenant, `key` = the tenant ID). A drawing is kept when its tenant is deleted in ChirpStack; it is simply not reachable from the dropdown any more.
* The page is `frontend/src/pages/TopologyPage.jsx`, its boxes and panel are in `frontend/src/components/topology/`, and the rules are in `frontend/src/utils/topology.js`. It needs the `@xyflow/react` package: run `npm install` in `frontend/` once after updating.

### Choosing the ChirpStack tenant (Topology page) and the Settings lock

There is no ChirpStack tab in Settings any more. The **ChirpStack REST API address** (`CHIRPSTACK_API_URL`), the optional default device profile (`CHIRPSTACK_DEVICE_PROFILE_ID`) and the Analysis gRPC address (`CHIRPSTACK_GRPC_URL`) are lines of `backend/.env`. The **Tenant ID** and **API token** come from the tenant you activate: save the tenants in **Settings > Tenant Keys**, then pick one in the **Tenant** dropdown of the **Topology** page. The server checks the saved key with ChirpStack and, if it is accepted, makes that Tenant ID and token the connection; it is used by the very next request (no restart; the lists of applications and device profiles are loaded again). A key ChirpStack refuses never replaces a working connection, and the token never goes to the browser. (A connection that was saved in the database by an older version, address included, still wins over `.env`.)

* **Admin password.** Activating a tenant, like opening **Tenant Keys**, needs the Settings password. The Topology page asks for it in a small bar under the dropdown and closes the lock again when you leave the page. The password is set in `backend/.env`: `CHIRPSTACK_TAB_PASSWORD=...` (at least 8 characters; plain text, so the server warns at start-up) or, safer, a hash made with `npm run hash-password` in `CHIRPSTACK_TAB_PASSWORD_HASH`. If both are empty, the **admin login password** is used. It stays unlocked for `CHIRPSTACK_UNLOCK_MINUTES` (default 10). Five wrong passwords block that address for 15 minutes. Without a login (`AUTH_DISABLED=true`, development only) and without a password nothing is locked.
* The token is sealed with AES-256-GCM (keyed from `AUTH_SECRET` or `SETTINGS_SECRET`) in PostgreSQL; the settings are **not** part of the Database Backup.
* **Applications and devices are not in `.env` or Settings.** Every device has its own **Application ID** (Device Creation), so any number of ChirpStack applications work at the same time; add, rename and delete them on the **Application** page.
* API: `POST /api/settings/tenant-credentials/:id/activate`, the lock `GET /api/settings/chirpstack/lock`, `POST .../unlock`, `POST .../lock` (see `docs/API.md`).

#### Test publisher (`npm run sender`)

The test publisher no longer needs `APPLICATION_ID` or `DEVICE_EUI` in `.env`: it takes the device and its application from the devices registered in the database. `npm run sender -- chunk` uses the only registered device (with several devices it asks which one, or use `--device <DevEUI>`). `npm run sender -- rak --device <DevEUI> --application <Application ID>` needs no database at all. For `packed`, the number after it is the data bytes per chunk (`npm run sender -- packed 213 --device ...`).

### Top bar: where you are

The left of the top bar is a trail instead of a plain title: **Dashboard** on the dashboard, **Dashboard > Gateway**, **Dashboard > Settings** and so on on every other page, and **Dashboard > Tabular View > Payload History** (or **Payload Latest**) on a device's payload. The earlier items are links: click **Dashboard** to go back to the dashboard (ctrl / cmd click opens it in a new tab). On small phones the middle item is hidden so the open page keeps its room. The trail of every page is built by `breadcrumbsFor()` in `frontend/src/utils/routes.js`.

### Theme per user

The theme chosen in **Settings > Theme Customizer** is saved on the server for the signed-in user (PostgreSQL table `user_preferences`, one row per username; API `GET` / `PUT /api/preferences`). After logging out and in again, on any browser or device, the user's own theme is applied before the app is shown.

**Settings > Admin Profile** keeps the photo (JPG, PNG or GIF, up to 1 MB), full name, email, address label and full address of the signed-in user in the same record (API `GET` / `PUT /api/profile`). The name and photo are shown in the sidebar and the greeting in the top bar.

**Settings > Database Backup** (the third tab, after Admin Profile and Theme Customizer) shows what is stored: cards with the number of records and the data size of gateways, devices, admin and received data, plus charts (received data per day, data size by item, received data per gateway, received data per device; last 14 days). Tick the items to include, pick the **Download format** (JSON or CSV) and press **Download Backup**. JSON gives one file (`sensors-backup-<date>.json`) with every field. CSV gives one `.csv` file for a single item, or one `.zip` with a `.csv` per item when several are ticked (opens in Excel). The file is streamed, so a big received-data collection works. The login password is never in a backup. API `GET /api/backup/summary` and `GET /api/backup/download?include=gateways,devices,admin,receivedData&format=json|csv` (see `docs/API.md`). There is no restore function yet.

* The browser also keeps a copy (`localStorage`), only so the login pages and the first frame use the last theme of this browser. After sign-in the server's theme always wins.
* A user who has not chosen a theme on the server yet (for example, right after this update) keeps what their browser shows, and it is saved for them at the next login.
* If the server cannot be reached when a theme is chosen, the theme still changes and a warning says it is kept in this browser only.
* No setup is needed: the collection is created on the first choice.

## Forgot password

The login page has a **Forgot password?** link. It changes the password in two steps, both by email:

1. Enter the username or email. A **reset link** is emailed to `ADMIN_EMAIL` (valid `RESET_LINK_MINUTES`, default 15). The page always answers the same ("if that account exists..."), so it does not reveal whether an account exists.
2. Open the link, press **Send verification code**: a **6-digit code** is emailed (valid 10 minutes, 5 tries, 60 seconds between codes, 3 codes per link). Enter the code and the new password (8 to 128 characters).

Set it up in `backend/.env` (then `npm install` in `backend/`, it adds `nodemailer`):

```
ADMIN_EMAIL=you@example.com
APP_URL=https://dashboard.example.com     # public address of the dashboard, used in the link (dev: http://localhost:5173)
SMTP_HOST=smtp.example.com
SMTP_PORT=587                             # 465 = secure connection
SMTP_USER=...
SMTP_PASS=...
SMTP_FROM="LoRaWAN Dashboard <no-reply@example.com>"
```

* Without `ADMIN_EMAIL`, `APP_URL` and `SMTP_HOST` the feature answers `503 ... not set up`; normal login is not affected.
* The new password is saved as a scrypt hash in PostgreSQL (table `credentials`) and **replaces** `ADMIN_PASSWORD` / `ADMIN_PASSWORD_HASH` from `.env` (the server cannot rewrite `.env`). Every older login session ends when the password changes, and a "password was changed" email is sent.
* The link and the code are stored as hashes only; a new link cancels the older one; the link opens `APP_URL/reset-password?token=...` (links sent by earlier versions, `/?reset=...`, still work) and the token is removed from the address bar when the page opens. `APP_URL` is used (not the request's Host header) so nobody can send a link that points to another site.
* Limits per IP: 5 link requests, 10 code requests and 10 password changes per 15 minutes.
* If you lose access and email does not work, set a new `ADMIN_PASSWORD_HASH` **and** delete the row of the `credentials` table (`DELETE FROM credentials;`), otherwise the saved password still wins.
* API: `POST /api/auth/forgot`, `POST /api/auth/reset/code`, `POST /api/auth/reset` (see `docs/API.md`).

## Analysis page

The **Analysis** page (sidebar) has Gateway, Application and Device dropdowns that narrow each other. When an application is chosen, the page lists the **LoRaWAN frames** ChirpStack records for its devices, in the same style as the "LoRaWAN frames" tab of a device in the ChirpStack web UI: time, a pill with the frame type (UnconfirmedDataUp, JoinRequest, ...) and chips such as `DevAddr: 01d17bf2` and `DevEUI: 50c6c10d19c40cce` (plus FCnt, FPort, gateway, RSSI / SNR, frequency / SF when ChirpStack sends them). Click the pill to see the full ChirpStack JSON of the frame. Choose a device to see only its frames. Choosing a gateway shows only the frames that gateway heard or sent. **Pause**, **Clear**, **Download** (JSON) and an uplink / downlink filter are above the list; the newest 500 frames are kept.

* It needs the ChirpStack connection (`CHIRPSTACK_API_URL` and `CHIRPSTACK_API_TOKEN`, see "ChirpStack sync"). The device list comes from the REST API. **The frames cannot come from the REST API** (ChirpStack's REST proxy has no endpoint for them, it answers "Not Found"): the backend reads them from the ChirpStack **server** itself with gRPC-web, `api.DeviceService/StreamFrames`, the same call the web UI makes. That address is `CHIRPSTACK_GRPC_URL` (for example `http://192.168.1.10:8080`); if it is empty, the host of `CHIRPSTACK_API_URL` with port **8080** is used. Set it when ChirpStack is behind a reverse proxy or uses another port.
* The browser asks the backend (`GET /api/analysis/frames`, server-sent events) and the backend keeps one stream open per device. ChirpStack sends its recent frames first and then new ones as they happen; it keeps only a short history per device, so older frames are not available.
* An application with more than 50 devices shows the first 50 (`ANALYSIS_MAX_DEVICES`, up to 200); choose a device to see another one.
* A stream that breaks is opened again after 3 seconds (doubling up to 30 seconds). A refused API key, a wrong `CHIRPSTACK_GRPC_URL` or a device unknown to ChirpStack is shown above the list and not retried.
* If you serve the dashboard behind nginx, turn off response buffering for `/api/analysis/` (the backend already sends `X-Accel-Buffering: no`).
* Code: `backend/src/services/grpcWeb.js` (gRPC-web framing and the protobuf messages, no extra packages), `frames.service.js` (frame rows), `analysis.controller.js`. Test: `node backend/test/frames.test.js` (uses a fake ChirpStack).

## Tailwind CSS

The whole frontend is styled with **Tailwind CSS 4** utility classes (`tailwindcss` + `@tailwindcss/vite`, plugin in `frontend/vite.config.js`). `frontend/src/styles/tailwind.css` is the **only stylesheet**; there is no `tailwind.config.js` (v4 finds the classes in the source by itself). Run `npm install` in `frontend/` once.

* **Write utilities.** `className="flex items-center gap-2.5 rounded-[6px] bg-[#34495e] px-4 py-2 text-white"`. Colours and sizes that are not on Tailwind's scale are arbitrary values (`bg-[#34495e]`, `w-[250px]`, `[transition:left_0.3s_ease]`). States and screens are variants: `hover:bg-[#e8f0fe]`, `focus:`, `disabled:`, `before:`, `max-[768px]:` (phones, the same limit as `hooks/useIsMobile.js`), `motion-reduce:`. Conditional looks are plain JavaScript: `` className={`... ${active ? 'bg-[#3498db] text-white' : 'bg-white'}`} ``. Write every class in full (never `` `bg-${color}` ``): Tailwind finds classes by reading the source text.
* **Shared looks are constants** next to the components that use them: `components/auth/authClasses.js` (login, forgot password, reset password), `components/common/modalClasses.js` (pop-up windows), and the sidebar / toast constants at the top of their files.
* **`style={{}}` is only for values that exist at run time**: a colour that comes from data, a tooltip position, a table column width. `frontend/test/styles.test.js` fails when a file gets more inline styles than listed there, or when a `.css` file other than `tailwind.css` appears.
* **`tailwind.css`** holds only what classes cannot say: the reset (`* { margin: 0; padding: 0; box-sizing: border-box }` in `@layer base`) and the `@keyframes` of the animations, registered in `@theme` as `--animate-*` and used as `animate-toast-in`, `animate-login-spin`, ... To add an animation: add the variable and its `@keyframes` there, then use `animate-<name>`.
* **Page background, font and the login screen's no-scroll rule** are classes on `<html>`, `<body>` and `#root` in `frontend/index.html`.
* **Phone layout of the pages** is a list of arbitrary variants on `<main>` in `App.jsx` (`PAGE_AREA`): pages use the full width, wide tables scroll sideways, rows of buttons wrap, fields stay 16 px so iPhones do not zoom.
* Only Tailwind's theme and utilities are loaded, **not its "preflight" reset**, so every page keeps the look it had. To get the reset too, change `tailwind.css` to a single `@import "tailwindcss";` and check every page afterwards.

## Frontend stack (Vite 6, React 19)

The frontend moved from Webpack 5 + Babel + React 18 to **Vite 6 + React 19** (`@vitejs/plugin-react` 4). What changed: `webpack.config.js` and `public/index.html` are replaced by `vite.config.js` and `index.html` in the frontend root; `__WS_BASE__` (the WebSocket address the code uses) is now set with Vite's `define` (the backend address in development, the page's own host in production); the build output is still `frontend/dist`, so the backend serves it as before. The React code needed no changes: it uses no APIs that React 19 removed. After upgrading, delete the old `frontend/node_modules` and run `npm install` again.

## Sharing the code with the team

* **Do not copy `node_modules`** (zip, USB or chat). Share the project without it, or use git: `.gitignore` already leaves it out. A copied `node_modules` made on another computer or Node version is what causes broken installs.
* After getting the code, run `npm install` once in the project root. It installs the backend and the frontend, including `vite@6` and `@vitejs/plugin-react@4`, so no extra `npm install -D ...` command is needed. Then copy `backend/.env.example` to `backend/.env` and fill it in.
* Commit `frontend/package-lock.json` (and `backend/package-lock.json`) so everyone gets exactly the same versions. If the frontend one does not exist yet, run `npm install` in `frontend/` once and commit the file it creates.
* If a computer still has problems, delete `node_modules` in the root, `backend/` and `frontend/`, then run `npm install` again.

## Payload History: table and Excel export

Tabular View -> the clock icon of a device opens **Payload History**. Use the **Graph | Table** switch at the top:

* **Table** lists every entry of the history (newest first): date and time, Complete or Chunk, chunks received, number of samples, min, max, average and battery. The **eye icon** at the end of each row opens a popup with a preview of that entry: its type, sample count, min, max, average and battery, a small chart of the samples and **all of its values, chunk by chunk**: every chunk is a column (chunk number, arrival time, samples, min, max) with its values listed underneath, so a 29-chunk dataset shows 29 columns and all 4096 values (scroll right and down; the headers and the first column stay in view). The Excel file has the same layout. The popup has a **Download** button that saves that one entry as an Excel file (`payload_history_<device>_entry-<n>_<date-time>.xlsx`) with two sheets (see *Excel files* below for the look):
  * *Chunk values* (first sheet): the entry's details and totals at the top (**Total chunks** and **Total samples** are formulas), then **every chunk as a column** (Chunk # 1, 2, 3 ... with its arrival time, number of samples, min and max) and **all of its values printed underneath** in the order they were received. A complete 29-chunk dataset shows 29 columns and all 4096 values.
  * *Samples*: every value in one list, with the chunk it came from and its sample number. The popup shows a snapshot taken when the icon was clicked, so it does not change while new uplinks arrive.
* **Export to Excel** downloads `payload_history_<device>_<date-time>.xlsx` with four sheets:
  * *Summary*: one row per entry. **Chunks** is a number: for a complete dataset all the chunks it was built from (29 for a 29-chunk dataset), for a chunk that is still arriving 1. **Progress** shows the same as text (`29/29 chunks`, `3/29 chunks`). The last row, **Total**, uses `=SUM(...)` formulas for Chunks and Samples.
  * *Chunks*: one row per chunk of every entry: chunk number (1, 2, 3 ...), its index as the node sent it (0, 1, 2 ...), when it arrived, how many samples it held, min, max, and which sample numbers it covers. Its **Total** row uses `=COUNT(...)` for the number of chunks and `=SUM(...)` for the samples, so you can check that it agrees with the Summary total.
  * *Samples*: one row per sample value with the **chunk it came from**, the sample number inside the entry, and the value.
  * *Info*: device name, DevEUI, number of entries, total chunks, total samples and the export time.
  Dates are real Excel dates and numbers are real numbers, so sorting and charts work.

The history is kept while the dashboard is open and holds the last 100 entries of the device (a complete dataset replaces its chunks). Run `npm test` in the project root to run the backend and frontend tests.

**How chunks are counted:** a chunk is counted once. When the last chunk of a dataset arrives, its separate chunk rows are replaced by one *Complete* row that keeps the list of its chunks, so a 29-chunk dataset is 29 chunks before and after it completes (never 58). The decoder reports that list for every finished dataset (`decodedPayload.chunks` = `[{ index, sampleCount, receivedAt }]` and `chunkCount`); a resent chunk replaces the earlier copy and is not counted twice.

**Excel files:** both downloads are written by the project itself (`frontend/src/utils/xlsxWriter.js`, no extra package), because the Excel library the project already uses (SheetJS community edition) cannot write colours or fonts. The files use one template: dark header row in the same colour as the dashboard tables, a light label column, a green *Complete* / orange *Chunk* badge, highlighted total rows, banded rows, thin borders, Arial 10, no grid lines, frozen header row / label column, a filter on the Samples sheet and a coloured sheet tab. To change the colours or fonts edit the `ST` styles at the top of `frontend/src/utils/exportPayloadHistory.js`.
