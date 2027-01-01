import { DatabaseSync } from 'node:sqlite';
import { requireEnv } from './config.js';

let clientPromise = null;
function localClient(path) {
  const native = new DatabaseSync(path.replace(/^file:/, ''));
  return {
    execute(input, extraArgs = []) {
      const sql = typeof input === 'string' ? input : input.sql;
      const args = typeof input === 'string' ? extraArgs : (input.args || []);
      const stmt = native.prepare(sql);
      if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql)) return { rows: stmt.all(...args) };
      const info = stmt.run(...args);
      return { rows: [], rowsAffected: info.changes, lastInsertRowid: info.lastInsertRowid };
    },
    executeBatch(stmts) { for (const s of stmts) this.execute(typeof s === 'string' ? { sql: s } : s); },
  };
}
export async function db() {
  if (!clientPromise) {
    const { TURSO_URL: configuredUrl, TURSO_TOKEN: configuredToken } = requireEnv(['TURSO_URL', 'TURSO_TOKEN']);
    const url = configuredUrl.trim();
    if (url.startsWith('file:')) {
      clientPromise = Promise.resolve(localClient(url));
    } else {
      const { createClient } = await import('@tursodatabase/serverless/compat');
      clientPromise = Promise.resolve(createClient({ url, ...((configuredToken || '').trim() ? { authToken: configuredToken.trim() } : {}) }));
    }
  }
  return clientPromise;
}

let migrated = false;
export async function ensureSchema() {
  const c = await db();
  if (migrated) return c;
  const statements = [
    `CREATE TABLE IF NOT EXISTS cars (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      make TEXT NOT NULL,
      model TEXT NOT NULL,
      year INTEGER NOT NULL,
      price_etb INTEGER,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS car_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      car_id INTEGER NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
      position INTEGER NOT NULL DEFAULT 0,
      thumb_key TEXT NOT NULL,
      medium_key TEXT NOT NULL,
      large_key TEXT NOT NULL,
      width INTEGER,
      height INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_cars_make ON cars(make)`,
    `CREATE INDEX IF NOT EXISTS idx_cars_model ON cars(model)`,
    `CREATE INDEX IF NOT EXISTS idx_cars_year ON cars(year)`,
    `CREATE INDEX IF NOT EXISTS idx_cars_status ON cars(status)`,
    `CREATE INDEX IF NOT EXISTS idx_cars_created_at ON cars(created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_photos_car ON car_photos(car_id, position)`,
    `CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL,
      car_id INTEGER,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS telegram_posts (
      chat_id TEXT NOT NULL,
      message_id INTEGER NOT NULL,
      media_group_id TEXT,
      car_id INTEGER,
      photo_file_id TEXT,
      PRIMARY KEY (chat_id, message_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_telegram_media_group ON telegram_posts(chat_id, media_group_id)`,
  ];
  // Run schema statements individually. Some Turso endpoints reject the
  // client's multi-statement batch request with HTTP 400.
  for (const sql of statements) {
    await c.execute(sql);
  }
  migrated = true;
  return c;
}

export async function all(c, sql, args = []) {
  return (await c.execute({ sql, args })).rows;
}
export async function one(c, sql, args = []) {
  return (await c.execute({ sql, args })).rows[0] ?? null;
}
export async function run(c, sql, args = []) {
  return c.execute({ sql, args });
}

export function photoUrls(row, publicUrl) {
  if (!row) return null;
  const base = publicUrl.replace(/\/$/, '');
  return {
    id: row.id,
    position: row.position,
    thumb_url: `${base}/${row.thumb_key}`,
    medium_url: `${base}/${row.medium_key}`,
    large_url: `${base}/${row.large_key}`,
    thumb_key: row.thumb_key,
    medium_key: row.medium_key,
    large_key: row.large_key,
    width: row.width,
    height: row.height,
  };
}
