import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PutObjectCommand, DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { requireEnv } from './config.js';

export const MAX_PHOTOS = 10;
export const MAX_BYTES = 10 * 1024 * 1024;

let s3Promise = null;
const LOCAL_UPLOAD_ROOT = fileURLToPath(new URL('../../public/uploads/', import.meta.url));

function s3() {
  if (!s3Promise) {
    const env = requireEnv(['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL']);
    s3Promise = Promise.resolve(new S3Client({
      region: 'auto',
      endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
    }));
  }
  return s3Promise;
}

export function validatePhotoPayloads(photos) {
  if (!Array.isArray(photos) || !photos.length) return 'Photos: at least one photo is required.';
  if (photos.length > MAX_PHOTOS) return `Photos: maximum ${MAX_PHOTOS} per car.`;
  for (let i = 0; i < photos.length; i++) {
    const d = photos[i]?.dataUrl || '';
    if (!/^data:image\/(jpeg|png|webp|gif|avif);base64,/.test(d)) return `Photos: image ${i + 1} is not a supported image.`;
    if ((d.length * 3) / 4 > MAX_BYTES) return `Photos: image ${i + 1} exceeds 10 MB.`;
  }
  return null;
}

// Uploads 400 / 1000 / 1800px WebP copies under one unique key prefix and returns the R2 object keys.
export async function uploadCarPhoto(dataUrl) {
  const local = process.env.LOCAL_FILE_STORAGE === '1';
  const env = local ? null : requireEnv(['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL']);
  const client = local ? null : await s3();
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  const base = `cars/${randomUUID()}`;
  const sizes = [{ tag: 'thumb', width: 400 }, { tag: 'medium', width: 1000 }, { tag: 'large', width: 1800 }];
  const keys = {};
  for (const { tag, width } of sizes) {
    const { data, info } = await sharp(buf).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    keys[tag + '_key'] = `${base}-${tag}.webp`;
    if (tag === 'large') { keys.width = info.width; keys.height = info.height; }
    if (local) {
      const path = resolve(LOCAL_UPLOAD_ROOT, keys[tag + '_key']);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, data);
    } else {
      await client.send(new PutObjectCommand({
        Bucket: env.R2_BUCKET,
        Key: keys[tag + '_key'],
        Body: data,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      }));
    }
  }
  return keys;
}

export async function deletePhotoKeys(row) {
  if (process.env.LOCAL_FILE_STORAGE === '1') {
    for (const key of [row.thumb_key, row.medium_key, row.large_key]) {
      if (!key) continue;
      try { await unlink(resolve(LOCAL_UPLOAD_ROOT, key)); } catch {}
    }
    return;
  }
  const env = requireEnv(['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']);
  const client = await s3();
  for (const key of [row.thumb_key, row.medium_key, row.large_key]) {
    if (!key) continue;
    try { await client.send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET, Key: key })); } catch {}
  }
}
