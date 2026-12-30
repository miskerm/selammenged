// Reads every required environment variable at request time.
// The static site builds without credentials; DB/upload calls return a clear setup error.
export const ENV_KEYS = [
  'TURSO_URL',
  'TURSO_TOKEN',
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'R2_PUBLIC_URL',
  'SESSION_SECRET',
];

export function setupError(keys) {
  const e = new Error(
    `Setup error: missing ${keys.join(', ')}. For npm run dev, add them to a local .env file. For Vercel, add them under Project Settings → Environment Variables and redeploy.`
  );
  e.status = 503;
  return e;
}

export function requireEnv(keys) {
  const localDatabase = process.env.TURSO_URL?.startsWith('file:');
  const localStorage = process.env.LOCAL_FILE_STORAGE === '1';
  const localOnlyKeys = new Set([
    ...(localDatabase ? ['TURSO_TOKEN'] : []),
    ...(localStorage ? ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'] : []),
  ]);
  const missing = keys.filter(k => !localOnlyKeys.has(k) && (!process.env[k] || process.env[k] === ''));
  if (missing.length) throw setupError(missing);
  const out = {};
  for (const k of keys) out[k] = process.env[k];
  return out;
}

export function envStatus() {
  const localDatabase = process.env.TURSO_URL?.startsWith('file:');
  const localStorage = process.env.LOCAL_FILE_STORAGE === '1';
  const localOnlyKeys = new Set([
    ...(localDatabase ? ['TURSO_TOKEN'] : []),
    ...(localStorage ? ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'] : []),
  ]);
  const missing = ENV_KEYS.filter(k => !localOnlyKeys.has(k) && (!process.env[k] || process.env[k] === ''));
  return { configured: missing.length === 0, missing };
}
