# Selam Menged

A first-person 3D curved gallery (three.js) car marketplace for Ethiopia, with a secure admin dashboard, Turso database, Cloudflare R2 photo storage, and a Telegram channel feed for the broker. Buyers only enter their phone number to be contacted; there is no buyer account.

## Project layout

| Path | Purpose |
|---|---|
| `index.html` | Public curved 3D gallery (with a 2D canvas projection fallback when WebGL is blocked), car page, list, phone-only contact form |
| `admin.html` | Admin dashboard (`/admin`): login, add/edit/hide/delete cars and upload photos |
| `public/art-sheet.png` | Original 1744×2336 artwork sheet used as the local visual fallback |
| `public/uploads/` | Local photo storage used only in `npm run dev` when R2 credentials are absent |
| `api/_lib/` | Shared config, HTTP/error handling, Turso DB, R2/local storage, admin auth |
| `api/cars/` | `GET/POST /api/cars`, `GET/PATCH/DELETE /api/cars/:id` |
| `api/admin/` | `POST /api/admin/login`, `POST /api/admin/logout` |
| `api/telegram/webhook.js` | `POST /api/telegram/webhook` for broker channel posts |
| `api/leads.js` | `POST /api/leads` — buyer phone number only |
| `api/health.js` | `GET /api/health` — DB and storage status |
| `vite.config.js` | Dev-only local API + `/admin` routing; production Vite build inputs |
| `vercel.json` | Vercel build, serverless API routes and rewrites |

Unused placeholder car images (`public/car-1.jpg`–`car-4.jpg`) were removed; the live collection comes from Turso, with `public/art-sheet.png` as the local fallback.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173/` for the gallery and `http://localhost:5173/admin` for the dashboard. Without Turso/R2 credentials, dev mode uses `local-dev.db` (SQLite) and `public/uploads/` for photos automatically.

**Admin login:** username `misker`, password `miskerjr` (override with `ADMIN_USERNAME` / `ADMIN_PASSWORD`).

## Vercel setup

Import this folder into Vercel. `vercel.json` uses `@vercel/static-build` (`dist`) and `@vercel/node` for `api/**/*.js`, with rewrites for `/` → `/index.html` and `/admin` → `/admin.html`. The build succeeds without credentials; API actions that need them return a clear `503 Setup error` naming the missing variables.

In **Vercel → Project → Settings → Environment Variables**, add:

| Variable | Description |
|---|---|
| `TURSO_URL` | Turso database URL (`libsql://...`) |
| `TURSO_TOKEN` | Turso auth token |
| `R2_ACCOUNT_ID` | Cloudflare R2 account ID |
| `R2_ACCESS_KEY_ID` | R2 API token access key |
| `R2_SECRET_ACCESS_KEY` | R2 API token secret |
| `R2_BUCKET` | R2 bucket name |
| `R2_PUBLIC_URL` | Public/custom domain for the R2 bucket (no trailing slash) |
| `ADMIN_USERNAME` | Admin username (default `misker`) |
| `ADMIN_PASSWORD` | Admin password (default `miskerjr` — change before public launch) |
| `SESSION_SECRET` | Long random secret used to sign the HttpOnly admin session cookie |
| `BOT_TOKEN` | Telegram bot token (for the `Misker_10` channel webhook) |
| `WEBHOOK_SECRET` | Secret token header for `POST /api/telegram/webhook` |
| `GROUP_ID` | Numeric/channel ID for the `Misker_10` Telegram channel |

Every uploaded car photo is converted to 400 / 1000 / 1800 px WebP copies; the three R2 object keys are stored in the matching `car_photos` record in Turso, and URLs are generated from `R2_PUBLIC_URL`. The 3D wall uses the 400 px copy, the car page and cards use the 1000 px copy, and zoom uses the 1800 px copy.

### Telegram channel

The channel is **Telegram** (`Misker_10`). Add the bot as an administrator of that channel with permission to read channel posts, then register the webhook at `https://<your-domain>/api/telegram/webhook` with `X-Telegram-Bot-Api-Secret-Token` set to `WEBHOOK_SECRET`. Only posts from `GROUP_ID` are accepted. Caption format: make, model, year, price, then description (one per line), or labeled `Make:` / `Model:` / `Year:` / `Price:` / `Description:` lines. Photo albums become one car; reply `SOLD` to hide/mark sold.

### Admin

Sign in at `/admin` with `misker` / `miskerjr`. Add, edit, hide or delete cars and upload up to 10 photos (10 MB each, images only). Saved cars appear in the admin list and public gallery immediately and after a refresh.

## Commands

```bash
npm install     # install dependencies and update package-lock.json
npm run build   # build dist/ for Vercel
npm run dev     # local dev server with local API routes
```
