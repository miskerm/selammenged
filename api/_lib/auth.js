import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { requireEnv } from './config.js';

const COOKIE = 'sm_admin';
const MAX_AGE = 7 * 86400;

function sign(payload) {
  const { SESSION_SECRET } = requireEnv(['SESSION_SECRET']);
  return createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'misker';
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'miskerjr';

export function checkCredentials(username, password) {
  const h1 = createHash('sha256').update(String(username || '')).digest('hex');
  const h2 = createHash('sha256').update(ADMIN_USERNAME).digest('hex');
  const p1 = createHash('sha256').update(String(password || '')).digest('hex');
  const p2 = createHash('sha256').update(ADMIN_PASSWORD).digest('hex');
  return safeEqual(h1, h2) && safeEqual(p1, p2);
}

export function createSessionCookie() {
  const exp = String(Math.floor(Date.now() / 1000) + MAX_AGE);
  const payload = `admin.${exp}`;
  const secure = process.env.LOCAL_DEV_SERVER === '1' ? '' : 'Secure; ';
  return `${COOKIE}=${payload}.${sign(payload)}; HttpOnly; ${secure}SameSite=Lax; Path=/; Max-Age=${MAX_AGE}`;
}

export function clearSessionCookie() {
  const secure = process.env.LOCAL_DEV_SERVER === '1' ? '' : 'Secure; ';
  return `${COOKIE}=; HttpOnly; ${secure}SameSite=Lax; Path=/; Max-Age=0`;
}

export function isAdmin(req) {
  const raw = (req.headers.cookie || '').match(/sm_admin=([^;]+)/)?.[1] || '';
  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== 'admin') return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  try { return safeEqual(parts[2], sign(payload)); }
  catch { return false; } // missing SESSION_SECRET
}

export function requireAdmin(req) {
  if (!isAdmin(req)) {
    const e = new Error('Admin sign-in required.');
    e.status = 401;
    throw e;
  }
}
