import { envStatus } from './_lib/config.js';
import { send, withError } from './_lib/http.js';

export default async function handler(req, res) {
  return withError(req, res, async () => {
    const status = envStatus();
    let database = 'not configured';
    if (process.env.TURSO_URL && process.env.TURSO_TOKEN) {
      try {
        const { ensureSchema, one } = await import('./_lib/db.js');
        const c = await ensureSchema();
        await one(c, 'SELECT 1 AS ok');
        database = 'ok';
      } catch (e) {
        database = `error: ${e.message}`;
      }
    }
    send(res, 200, { ok: true, database, storage: process.env.R2_BUCKET ? 'configured' : 'not configured', missing: status.missing, time: new Date().toISOString() });
  });
}
