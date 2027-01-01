export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

export async function readJson(req, maxBytes = 25 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > maxBytes) { const e = new Error('Request too large (max 25 MB).'); e.status = 413; throw e; }
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { const e = new Error('Invalid JSON body.'); e.status = 400; throw e; }
}

const buckets = new Map();
export function rateLimit(key, limit = 20, windowMs = 60_000) {
  const now = Date.now();
  const b = buckets.get(key) || { n: 0, t: now };
  if (now - b.t > windowMs) { b.n = 0; b.t = now; }
  if (++b.n > limit) { const e = new Error('Too many requests. Try again shortly.'); e.status = 429; throw e; }
  buckets.set(key, b);
}

// One error handler for all API routes. Never logs tokens, cookies or screenshots.
export async function withError(req, res, fn) {
  const started = Date.now();
  try {
    await fn();
  } catch (e) {
    const status = e.status || 500;
    const message = status === 500 ? 'Server error. Please try again.' : e.message;
    console.warn(`[api] ${new Date().toISOString()} ${req.method} ${req.url} status=${status} ms=${Date.now() - started} ${message}`, status === 500 ? e.stack?.split('\n').slice(0,3).join(' | ') : '');
    if (!res.headersSent) send(res, status, { error: message });
  }
}
