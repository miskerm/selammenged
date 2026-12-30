import { all, ensureSchema, photoUrls, run } from '../_lib/db.js';
import { requireEnv } from '../_lib/config.js';
import { isAdmin, requireAdmin } from '../_lib/auth.js';
import { rateLimit, readJson, send, withError } from '../_lib/http.js';
import { uploadCarPhoto, validatePhotoPayloads } from '../_lib/storage.js';

function validateCar(b) {
  if (!String(b.make || '').trim()) return 'Make: required.';
  if (!String(b.model || '').trim()) return 'Model: required.';
  const y = Number(b.year);
  if (!Number.isInteger(y) || y < 1950 || y > new Date().getFullYear()) return `Year: enter a year between 1950 and ${new Date().getFullYear()}.`;
  if (b.price_etb != null && b.price_etb !== '' && (!Number.isFinite(+b.price_etb) || +b.price_etb < 0)) return 'Price (ETB): enter a valid amount.';
  return null;
}

export async function carWithPhotos(c, photos) {
  return { ...c, photos: photos.filter(p => p.car_id === c.id).map(p => photoUrls(p, c.publicUrl)) };
}

export default async function handler(req, res) {
  return withError(req, res, async () => {
    const env = requireEnv(['TURSO_URL', 'TURSO_TOKEN', 'R2_PUBLIC_URL']);
    const db = await ensureSchema();

    if (req.method === 'GET') {
      const showAll = req.query?.all === '1' && isAdmin(req);
      const list = await all(db, `SELECT * FROM cars ${showAll ? '' : "WHERE status = 'active'"} ORDER BY make COLLATE NOCASE ASC, model COLLATE NOCASE ASC, year ASC, id ASC`);
      const ids = list.map(c => c.id);
      const photos = ids.length ? await all(db, `SELECT * FROM car_photos WHERE car_id IN (${ids.map(() => '?').join(',')}) ORDER BY position`, ids) : [];
      return send(res, 200, { cars: list.map(c => carWithPhotos({ ...c, publicUrl: env.R2_PUBLIC_URL }, photos)) });
    }

    if (req.method === 'POST') {
      requireAdmin(req);
      rateLimit('car-create', 30);
      const b = await readJson(req);
      const err = validateCar(b);
      if (err) return send(res, 400, { error: err });
      const pErr = validatePhotoPayloads(b.photos);
      if (pErr) return send(res, 400, { error: pErr });
      // Upload full-size photos to R2 first, then store each R2 object key in Turso.
      const uploaded = [];
      for (const p of b.photos) uploaded.push(await uploadCarPhoto(p.dataUrl));
      const r = await run(db, 'INSERT INTO cars (make, model, year, price_etb, description, status) VALUES (?,?,?,?,?,?)',
        [String(b.make).trim(), String(b.model).trim(), Number(b.year), b.price_etb ? +b.price_etb : null, b.description || null, b.status === 'hidden' ? 'hidden' : 'active']);
      const carId = Number(r.lastInsertRowid);
      for (let i = 0; i < uploaded.length; i++) {
        const u = uploaded[i];
        await run(db, 'INSERT INTO car_photos (car_id, position, thumb_key, medium_key, large_key, width, height) VALUES (?,?,?,?,?,?,?)',
          [carId, i, u.thumb_key, u.medium_key, u.large_key, u.width, u.height]);
      }
      return send(res, 201, { id: carId, message: 'Car saved.' });
    }

    send(res, 405, { error: 'Method not allowed.' });
  });
}
