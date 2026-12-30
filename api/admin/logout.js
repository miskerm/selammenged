import { clearSessionCookie } from '../_lib/auth.js';
import { send, withError } from '../_lib/http.js';

export default async function handler(req, res) {
  return withError(req, res, async () => {
    res.setHeader('Set-Cookie', clearSessionCookie());
    send(res, 200, { ok: true });
  });
}
