import { checkCredentials, createSessionCookie, isAdmin } from '../_lib/auth.js';
import { rateLimit, readJson, send, withError } from '../_lib/http.js';

export default async function handler(req, res) {
  return withError(req, res, async () => {
    if (req.method === 'GET') return send(res, 200, { authenticated: isAdmin(req) });
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
    rateLimit('admin-login:' + (req.headers['x-forwarded-for'] || 'x'), 10);
    const b = await readJson(req);
    if (!checkCredentials(b.username, b.password)) return send(res, 401, { error: 'Incorrect username or password.' });
    res.setHeader('Set-Cookie', createSessionCookie());
    send(res, 200, { ok: true });
  });
}
