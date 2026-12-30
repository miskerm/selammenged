# Autowell — car marketplace for Ethiopia

A first-person 3D curved gallery (three.js) home screen with car listings, a broker Telegram channel feed, website accounts with a five-day trial, Telebirr screenshot payments, Premium listings and an admin dashboard. Buyers contact sellers directly; Autowell does not sell cars itself.

## Front end (no build step)

`public/index.html` is the complete gallery + UI (embedded fonts and the owner's sample car photos). Open it directly or serve `public/` — no bundler required. Copy `index.html` into `public/` after editing:

```bash
cp index.html public/index.html
```

## Server setup

```bash
npm install
cp .env.example .env
# fill in every variable, then load the environment (e.g. set -a; source .env; set +a)
npm run dev
```

`config/env.js` fails loudly at startup if any required variable is missing. Turso migrations run from `server/db/schema.sql`.

### Environment variables

`TURSO_URL`, `TURSO_TOKEN`, `BOT_TOKEN`, `WEBHOOK_SECRET`, `BROKER_TELEGRAM_ID`, `GROUP_ID` (numeric id of the `Misker_10` channel), `CHANNEL_USERNAME` (`Misker_10`), `PRICE_PREMIUM_ETB`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`, `TRIAL_DAYS`, `PRICE_ETB`, `BROKER_TELEBIRR_NUMBER`, `BROKER_TELEBIRR_NAME` (optional `PORT`).

### Telegram broker channel

The broker can publish a vehicle as a single post or photo album in the configured Telegram channel. Add the bot as a channel administrator with permission to post/read channel updates. Set `BOT_TOKEN`, `WEBHOOK_SECRET`, and `GROUP_ID=@Misker_10` in the environment (a numeric channel ID also works).

Use either labeled lines or the positional format below. A photo album is imported as one car; its caption should be on the first photo.

```text
Make: Toyota
Model: Corolla
Year: 2018
Price: 1,500,000 ETB
Description: Clean interior, recently serviced.
```

Or, positionally: make, model, year, price, then description, each on its own line. The webhook imports new and edited channel posts to the cars table. To hide a listing, post `SOLD` as a reply to its original channel post.

After deploying the project to Vercel, register the webhook with Telegram using the deployment's HTTPS domain and the same `WEBHOOK_SECRET` configured in Vercel. Set allowed updates to `channel_post` and `edited_channel_post`, and use one webhook connection so album messages arrive in order. Do not put the bot token or webhook secret in frontend files or commit them.

### Ordering and Premium

Cars are sorted alphabetically A→Z by make, model, then year. Premium cars appear in their own Premium row at the top of the list and are marked in the gallery. Both the 3D walk and cursor-paged API (24 at a time, 30-second cache) follow this order.

### Trial, payments and Premium

New accounts get `TRIAL_DAYS` (5) free days starting at registration. After expiry posting is locked and their cars are hidden until a payment is approved. `/api/payments` issues a unique `AW-xxxxx` code; the screenshot uploaded on the website is stored on R2 and forwarded to the broker's private chat with Approve/Reject buttons. Approval sets `paid_until` (or `premium_until` for Premium) and unhides/marks their cars. Duplicate Telebirr transaction ids are rejected.

### Admin

`/admin.html` (API under `/api/admin/*`) is restricted to the broker: overview counts, cars/users/payments tables, feature/edit/hide/sold/delete, trial extension and debug panel.

## Tests

```bash
npm test
```

Covers Telegram signature verification, caption parsing, trial/paid/premium dates, and payment approval rules.

## Deploy

Deploy the Node server behind HTTPS (Fly.io / Railway / VPS + Caddy) with the env vars set, point the Telegram webhook at it, and configure `R2_PUBLIC_URL` as a Cloudflare R2 custom domain with long cache headers. `GET /api/health` checks the database and storage configuration.
