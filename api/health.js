import { envStatus } from './_lib/config.js';
import { send, withError } from './_lib/http.js';

async function probeTurso(url, token) {
  const endpoint = url.replace(/^(libsql|turso):\/\//, 'https://').replace(/\/+$/, '');
  const response = await fetch(`${endpoint}/v3/pipeline`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      baton: null,
      requests: [
        { type: 'execute', stmt: { sql: 'SELECT 1', args: [], want_rows: true } },
        { type: 'close' },
      ],
    }),
  });
  const body = await response.text();
  if (!response.ok) {
    let detail = body;
    try {
      const parsed = JSON.parse(body);
      detail = parsed.error || parsed.message || body;
    } catch {}
    detail = String(detail).replaceAll(token, '[redacted]').slice(0, 240);
    throw new Error(`Turso HTTP ${response.status}: ${detail || 'no error details returned'}`);
  }
  const result = JSON.parse(body).results?.[0];
  if (result?.type === 'error') throw new Error(result.error?.message || 'Turso query failed');
}

export default async function handler(req, res) {
  return withError(req, res, async () => {
    const status = envStatus();
    let database = 'not configured';
    if (process.env.TURSO_URL && process.env.TURSO_TOKEN) {
      try {
        await probeTurso(process.env.TURSO_URL.trim(), process.env.TURSO_TOKEN.trim());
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
