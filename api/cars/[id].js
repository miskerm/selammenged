import { all, ensureSchema, one, photoUrls, run } from '../_lib/db.js';
import { requireEnv } from '../_lib/config.js';
import { requireAdmin } from '../_lib/auth.js';
import { rateLimit, readJson, send, withError } from '../_lib/http.js';
import { deletePhotoKeys, uploadCarPhoto, validatePhotoPayloads } from '../_lib/storage.js';
import { carWithPhotos } from './index.js';

export default async function handler(req, res) {
  return withError(req, res, async () => {
    const env = requireEnv(['TURSO_URL', 'TURSO_TOKEN', 'R2_PUBLIC_URL']);
    const db = await ensureSchema();
    const id = Number(req.query?.id || req.url.split('?')[0].split('/').pop());
    if (!Number.isInteger(id)) return send(res, 400, { error: 'Invalid car id.' });
    const car = await one(db, 'SELECT * FROM cars WHERE id = ?', [id]);
    if (!car) return send(res, 404, { error: 'Car not found.' });

    if (req.method === 'GET') {
      const photos = await all(db, 'SELECT * FROM car_photos WHERE car_id = ? ORDER BY position', [id]);
      return send(res, 200, carWithPhotos({ ...car, publicUrl: env.R2_PUBLIC_URL }, photos));
    }

    requireAdmin(req);
    rateLimit('car-edit', 30);

    if (req.method === 'PATCH') {
      const b = await readJson(req);
      const make = b.make != null ? String(b.make).trim() : car.make;
      const model = b.model != null ? String(b.model).trim() : car.model;
      const year = b.year != null ? Number(b.year) : car.year;
      if (!make || !model) return send(res, 400, { error: 'Make and model are required.' });
      if (!Number.isInteger(year) || year < 1950 || year > new Date().getFullYear()) return send(res, 400, { error: 'Year must be between 1950 and now.' });
      await run(db, 'UPDATE cars SET make=?, model=?, year=?, price_etb=?, description=?, status=? WHERE id=?',
        [make, model, year, b.price_etb != null ? (b.price_etb === '' ? null : +b.price_etb) : car.price_etb,
          b.description != null ? b.description : car.description, b.status || car.status, id]);
      if (Array.isArray(b.photos) && b.photos.length) {
        const pErr = validatePhotoPayloads(b.photos);
        if (pErr) return send(res, 400, { error: pErr });
        const old = await all(db, 'SELECT * FROM car_photos WHERE car_id = ?', [id]);
        const uploaded = await Promise.all(b.photos.map(p => uploadCarPhoto(p.dataUrl)));
        for (const row of old) await deletePhotoKeys(row);
        await run(db, 'DELETE FROM car_photos WHERE car_id = ?', [id]);
        for (let i = 0; i < uploaded.length; i++) {
          const u = uploaded[i];
          await run(db, 'INSERT INTO car_photos (car_id, position, thumb_key, medium_key, large_key, width, height) VALUES (?,?,?,?,?,?,?)',
            [id, i, u.thumb_key, u.medium_key, u.large_key, u.width, u.height]);
        }
      }
      return send(res, 200, { ok: true });
    }

    if (req.method === 'DELETE') {
      const old = await all(db, 'SELECT * FROM car_photos WHERE car_id = ?', [id]);
      for (const row of old) await deletePhotoKeys(row);
      await run(db, 'DELETE FROM cars WHERE id = ?', [id]);
      return send(res, 200, { ok: true });
    }

    send(res, 405, { error: 'Method not allowed.' });
  });
}
