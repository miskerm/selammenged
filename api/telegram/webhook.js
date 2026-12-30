import { timingSafeEqual } from 'node:crypto';
import { all, ensureSchema, one, run } from '../_lib/db.js';
import { requireEnv } from '../_lib/config.js';
import { MAX_PHOTOS, uploadCarPhoto } from '../_lib/storage.js';
import { readJson, send, withError } from '../_lib/http.js';

function secretMatches(actual, expected) {
  const a = Buffer.from(String(actual || ''));
  const b = Buffer.from(String(expected || ''));
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

function parsePrice(value) {
  const raw = String(value || '').toLowerCase().trim();
  const numberText = raw.replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0];
  if (!numberText) return null;
  const amount = Number(numberText);
  const multiplier = /(?:m|mn|million|millions)(?:\b|$)/i.test(raw) ? 1_000_000
    : /(?:k|thousand|thousands)(?:\b|$)/i.test(raw) ? 1_000
    : 1;
  return Math.round(amount * multiplier);
}

const makes = ['Toyota', 'Isuzu', 'Hyundai', 'Nissan', 'Mitsubishi', 'Mazda', 'Suzuki', 'Kia', 'Honda', 'Ford', 'BMW', 'Mercedes-Benz', 'Volkswagen', 'Subaru', 'Land Rover', 'Peugeot', 'Renault', 'Volvo'];
const knownModelMakes = [
  ['Toyota', /\b(hilux|corolla|vitz|platz|hiace|yaris|rav4|prado|land cruiser|fortuner|dyna|coaster)\b/i],
  ['Isuzu', /\b(npr|elf|fsr|forward|d-max)\b/i],
  ['Hyundai', /\b(getz|accent|tucson|kona|elantra|i10|i20|i30)\b/i],
  ['Nissan', /\b(sunny|march|x-trail|patrol|navara)\b/i],
  ['Mitsubishi', /\b(lancer|pajero|canter|l200)\b/i],
  ['Mazda', /\b(demio|mazda\s*3|mazda\s*6|bt-50)\b/i],
  ['Suzuki', /\b(swift|vitara|alto|carry)\b/i],
  ['Kia', /\b(picanto|rio|sportage|sorento)\b/i],
  ['Honda', /\b(civic|fit|cr-v|accord)\b/i],
];

function inferMake(model) {
  const known = knownModelMakes.find(([, pattern]) => pattern.test(model));
  if (known) return known[0];
  const explicit = makes.find(make => make.toLowerCase() === String(model).trim().toLowerCase());
  return explicit || null;
}

function parseListing(text) {
  const lines = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const values = {};
  const descriptionLines = [];
  let keyed = false;
  let inDescription = false;
  const keys = {
    make: 'make', brand: 'make', model: 'model', year: 'year',
    price: 'price', priceetb: 'price', waga: 'price', 'ዋጋ': 'price',
    description: 'description', desc: 'description',
  };

  for (const line of lines) {
    const match = line.match(/^([^:=]+)\s*[:=]\s*(.*)$/);
    const key = match?.[1].toLowerCase().replace(/[\s_-]/g, '');
    if (match && keys[key]) {
      keyed = true;
      const field = keys[key];
      if (field === 'description') {
        inDescription = true;
        if (match[2]) descriptionLines.push(match[2]);
      } else {
        values[field] = match[2];
        inDescription = false;
      }
    } else if (inDescription || keyed) {
      // Keep extra labeled facts (fuel, mileage, transmission, colour, etc.)
      // in the description instead of silently dropping them.
      descriptionLines.push(line);
    }
  }

  if (!keyed && lines.length >= 4) {
    values.make = lines[0];
    values.model = lines[1];
    values.year = lines[2];
    values.price = lines[3];
    descriptionLines.push(...lines.slice(4));
  }

  const source = String(text || '').trim();
  if (!values.year) values.year = source.match(/\b(?:19|20)\d{2}\b/)?.[0];
  if (!values.price) {
    values.price = source.match(/(?:\bprice(?:\s*etb)?\b|\bwaga\b|ዋጋ)\s*[:=]?\s*([\d,]+(?:\.\d+)?\s*(?:million|millions|mn|m|thousand|thousands|k)?)/i)?.[1];
  }
  if (!String(values.model || '').trim()) {
    const yearIndex = source.search(/\b(?:19|20)\d{2}\b/);
    if (yearIndex >= 0) {
      const prefix = source.slice(0, yearIndex).replace(/\bmodel\s*[:=]?\s*$/i, '').trim();
      const makePrefix = prefix.match(new RegExp(`^(${makes.join('|')})\\s+(.+)$`, 'i'));
      if (makePrefix) {
        values.make = values.make || makePrefix[1];
        values.model = makePrefix[2];
      } else {
        values.model = prefix;
      }
    }
  }
  if (!String(values.make || '').trim()) values.make = inferMake(values.model || '');
  if (source && descriptionLines.length === 0 && !keyed) descriptionLines.push(source);

  const year = Number(String(values.year || '').match(/\d{4}/)?.[0]);
  if (!String(values.make || '').trim() || !String(values.model || '').trim() || !Number.isInteger(year)) return null;
  return {
    make: String(values.make).trim(),
    model: String(values.model).trim(),
    year,
    price_etb: parsePrice(values.price),
    description: descriptionLines.join('\n').trim() || null,
  };
}

async function downloadTelegramPhoto(fileId, botToken) {
  const metaResponse = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`);
  const meta = await metaResponse.json().catch(() => ({}));
  if (!metaResponse.ok || !meta.ok || !meta.result?.file_path) throw new Error('Telegram could not provide the channel photo.');

  const photoResponse = await fetch(`https://api.telegram.org/file/bot${botToken}/${meta.result.file_path}`);
  if (!photoResponse.ok) throw new Error('Telegram photo download failed.');
  const bytes = Buffer.from(await photoResponse.arrayBuffer());
  if (bytes.length > 10 * 1024 * 1024) throw new Error('Telegram photo exceeds 10 MB.');
  return `data:image/jpeg;base64,${bytes.toString('base64')}`;
}

async function addPhoto(db, carId, fileId, botToken) {
  const { count = 0 } = await one(db, 'SELECT COUNT(*) AS count FROM car_photos WHERE car_id = ?', [carId]);
  if (count >= MAX_PHOTOS) return;
  const dataUrl = await downloadTelegramPhoto(fileId, botToken);
  const photo = await uploadCarPhoto(dataUrl);
  const { position = -1 } = await one(db, 'SELECT COALESCE(MAX(position), -1) AS position FROM car_photos WHERE car_id = ?', [carId]);
  await run(db,
    'INSERT INTO car_photos (car_id, position, thumb_key, medium_key, large_key, width, height) VALUES (?,?,?,?,?,?,?)',
    [carId, position + 1, photo.thumb_key, photo.medium_key, photo.large_key, photo.width, photo.height]);
}

async function createCar(db, listing) {
  const result = await run(db,
    'INSERT INTO cars (make, model, year, price_etb, description, status) VALUES (?,?,?,?,?,?)',
    [listing.make, listing.model, listing.year, listing.price_etb, listing.description, 'active']);
  return Number(result.lastInsertRowid);
}

async function updateCar(db, carId, listing) {
  await run(db, 'UPDATE cars SET make = ?, model = ?, year = ?, price_etb = ?, description = ? WHERE id = ?',
    [listing.make, listing.model, listing.year, listing.price_etb, listing.description, carId]);
}

export default async function handler(req, res) {
  return withError(req, res, async () => {
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
    const env = requireEnv(['BOT_TOKEN', 'WEBHOOK_SECRET', 'GROUP_ID']);
    if (!secretMatches(req.headers['x-telegram-bot-api-secret-token'], env.WEBHOOK_SECRET)) {
      return send(res, 401, { error: 'Invalid Telegram webhook secret.' });
    }

    const update = await readJson(req, 1024 * 1024);
    const message = update.channel_post || update.edited_channel_post;
    const configuredChannel = String(env.GROUP_ID).trim();
    const channelMatches = configuredChannel.startsWith('@')
      ? String(message?.chat?.username || '').toLowerCase() === configuredChannel.slice(1).toLowerCase()
      : String(message?.chat?.id || '') === configuredChannel;
    if (!message?.chat || !channelMatches) {
      return send(res, 200, { ok: true, ignored: 'not the configured channel' });
    }

    const db = await ensureSchema();
    const chatId = String(message.chat.id);
    const messageId = Number(message.message_id);
    const text = message.caption || message.text || '';
    const listing = parseListing(text);

    if (/^\s*SOLD\b/i.test(text) && message.reply_to_message?.message_id) {
      const original = await one(db,
        'SELECT car_id FROM telegram_posts WHERE chat_id = ? AND message_id = ?',
        [chatId, Number(message.reply_to_message.message_id)]);
      if (original?.car_id) await run(db, "UPDATE cars SET status = 'hidden' WHERE id = ?", [original.car_id]);
      return send(res, 200, { ok: true, sold: Boolean(original?.car_id) });
    }

    const existing = await one(db,
      'SELECT car_id, photo_file_id FROM telegram_posts WHERE chat_id = ? AND message_id = ?',
      [chatId, messageId]);
    if (existing?.car_id && !update.edited_channel_post) {
      return send(res, 200, { ok: true, duplicate: true });
    }

    let groupCar = null;
    if (message.media_group_id) {
      groupCar = await one(db,
        'SELECT car_id FROM telegram_posts WHERE chat_id = ? AND media_group_id = ? AND car_id IS NOT NULL ORDER BY message_id LIMIT 1',
        [chatId, String(message.media_group_id)]);
    }

    let carId = existing?.car_id || groupCar?.car_id || null;
    let createdCar = false;
    if (listing) {
      if (carId) await updateCar(db, carId, listing);
      else {
        carId = await createCar(db, listing);
        createdCar = true;
      }
    }

    const fileId = message.photo?.at(-1)?.file_id || null;
    if (existing) {
      await run(db,
        'UPDATE telegram_posts SET car_id = COALESCE(?, car_id), media_group_id = COALESCE(?, media_group_id), photo_file_id = COALESCE(?, photo_file_id) WHERE chat_id = ? AND message_id = ?',
        [carId, message.media_group_id ? String(message.media_group_id) : null, fileId, chatId, messageId]);
    } else {
      await run(db,
        'INSERT INTO telegram_posts (chat_id, message_id, media_group_id, car_id, photo_file_id) VALUES (?,?,?,?,?)',
        [chatId, messageId, message.media_group_id ? String(message.media_group_id) : null, carId, fileId]);
    }

    if (createdCar && message.media_group_id) {
      const pending = await all(db,
        'SELECT message_id, photo_file_id FROM telegram_posts WHERE chat_id = ? AND media_group_id = ? AND car_id IS NULL AND photo_file_id IS NOT NULL ORDER BY message_id',
        [chatId, String(message.media_group_id)]);
      await run(db,
        'UPDATE telegram_posts SET car_id = ? WHERE chat_id = ? AND media_group_id = ? AND car_id IS NULL',
        [carId, chatId, String(message.media_group_id)]);
      for (const item of pending) await addPhoto(db, carId, item.photo_file_id, env.BOT_TOKEN);
      if (fileId && !existing?.photo_file_id) await addPhoto(db, carId, fileId, env.BOT_TOKEN);
    } else if (fileId && carId && !existing?.car_id) {
      await addPhoto(db, carId, fileId, env.BOT_TOKEN);
    }

    return send(res, 200, { ok: true, car_id: carId });
  });
}
