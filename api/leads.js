import { ensureSchema, run } from './_lib/db.js';
import { rateLimit, readJson, send, withError } from './_lib/http.js';

// Client-side contact request: phone number only, no account needed.
export default async function handler(req, res) {
  return withError(req, res, async () => {
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
    rateLimit('lead:' + (req.headers['x-forwarded-for'] || 'x'), 10);
    const b = await readJson(req);
    const phone = String(b.phone || '').trim();
    if (phone.length < 7) return send(res, 400, { error: 'Phone number: enter a valid phone number.' });
    const db = await ensureSchema();
    await run(db, 'INSERT INTO leads (phone, car_id, created_at) VALUES (?,?,?)', [phone, b.car_id ? Number(b.car_id) : null, new Date().toISOString()]);
    send(res, 201, { ok: true, message: 'Received. The seller will contact you. Group: https://t.me/Misker_10' });
  });
}
