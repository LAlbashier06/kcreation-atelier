let cachedCatalog = null;

async function getCatalog(env, origin) {
  if (cachedCatalog) return cachedCatalog;
  const res = await env.ASSETS.fetch(new Request(new URL('/catalog.json', origin)));
  if (!res.ok) throw new Error('Catalog unavailable.');
  const rows = await res.json();
  cachedCatalog = new Map(rows.map(row => [row[0], row]));
  return cachedCatalog;
}

const SOURCES = new Set([
  'Messenger', 'Facebook page', 'Gmail / Email', 'Instagram', 'TikTok',
  'Text', 'In person', 'Phone', 'Other',
]);
const DOWN_STATES = new Set(['unverified', 'received']);
const DEPOSIT_STATES = new Set(['unverified', 'received', 'returned']);
const TABLES = { rental: 'requests', makeup: 'appointments' };
const MAKEUP_END = "COALESCE(until, strftime('%Y-%m-%dT%H:%M', slot, '+1 hour'))";
const MAX_BODY_BYTES = 8192;
const EMAIL_ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const RATE_BUCKET_CAP = 2000;
const rateBuckets = new Map();

class HttpError extends Error {
  constructor(message, status = 400, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

function json(status, data, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      ...extraHeaders,
    },
  });
}

function getClientIp(request) {
  return (request.headers.get('CF-Connecting-IP') || '').trim() || 'unknown';
}

function pruneRateBucket(key, windowMs, now = Date.now()) {
  const cutoff = now - windowMs;
  const entries = rateBuckets.get(key);
  if (!entries) return [];
  const active = entries.filter(ts => ts > cutoff);
  if (active.length) rateBuckets.set(key, active);
  else rateBuckets.delete(key);
  return active;
}

function checkRateLimit(scope, ip, maxHits, windowMs) {
  const key = `${scope}:${ip}`;
  const now = Date.now();
  const active = pruneRateBucket(key, windowMs, now);
  if (active.length >= maxHits) {
    const retryAfterSec = Math.max(1, Math.ceil((active[0] + windowMs - now) / 1000));
    throw new HttpError('Too many requests. Please wait a moment and try again.', 429, {
      'Retry-After': String(retryAfterSec),
    });
  }
  return key;
}

function recordRateHit(scope, ip, windowMs) {
  const key = `${scope}:${ip}`;
  const now = Date.now();
  const active = pruneRateBucket(key, windowMs, now);
  if (rateBuckets.size >= RATE_BUCKET_CAP && !rateBuckets.has(key)) {
    const oldestKey = rateBuckets.keys().next().value;
    if (oldestKey !== undefined) rateBuckets.delete(oldestKey);
  }
  active.push(now);
  rateBuckets.set(key, active);
}

function clearRateHits(scope, ip) {
  rateBuckets.delete(`${scope}:${ip}`);
}

function manilaNowParts() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    dateTime: `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`,
  };
}

function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isIsoDateTime(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  const [dPart, tPart] = value.split('T');
  if (!isIsoDate(dPart)) return false;
  const [hh, mm] = tPart.split(':').map(Number);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

function addMinutesIso(slot, minutes) {
  const [dPart, tPart] = slot.split('T');
  const [y, m, d] = dPart.split('-').map(Number);
  const [hh, mm] = tPart.split(':').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, hh, mm + minutes));
  const pad = n => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}`;
}

function catalogPrice(catalog, itemId) {
  const entry = catalog.get(itemId);
  if (entry && typeof entry[6] === 'number' && Number.isInteger(entry[6]) && entry[6] > 0) {
    return entry[6];
  }
  return null;
}

function addDaysIso(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function parseAccessories(catalog, raw, excludeItem = null) {
  if (raw == null || raw === '') return [];
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      throw new HttpError('Choose valid accessories from the KCreation catalog.');
    }
  }
  if (!Array.isArray(list) || list.length > 20) {
    throw new HttpError('Choose valid accessories from the KCreation catalog.');
  }
  const out = [];
  const seen = new Set();
  for (const entry of list) {
    if (typeof entry !== 'string') throw new HttpError('Choose valid accessories from the KCreation catalog.');
    const accId = entry.trim();
    if (!accId || accId === excludeItem || seen.has(accId)) continue;
    const cat = catalog.get(accId);
    if (!cat || cat[2] !== 'Accessories') {
      throw new HttpError('Choose valid accessories from the KCreation catalog.');
    }
    seen.add(accId);
    out.push(accId);
  }
  return out;
}

function storedAccessories(catalog, raw, excludeItem = null) {
  try {
    return parseAccessories(catalog, raw, excludeItem);
  } catch {
    return [];
  }
}

function parseFields(payload, limits) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new HttpError('Invalid request.');
  }
  const out = {};
  for (const [key, limit] of Object.entries(limits)) {
    const val = payload[key] ?? '';
    if (typeof val !== 'string' || val.length > limit || (key !== 'message' && !val.trim())) {
      throw new HttpError('Check the ' + key + ' field.');
    }
    out[key] = val.trim();
  }
  return out;
}

function parseOptionalEmail(raw) {
  if (raw == null || raw === '') return '';
  if (typeof raw !== 'string') throw new HttpError('Enter a valid email address, or leave it blank.');
  const cleaned = raw.trim();
  if (!cleaned) return '';
  if (cleaned.length > 160 || !EMAIL_ADDRESS.test(cleaned)) {
    throw new HttpError('Enter a valid email address, or leave it blank.');
  }
  return cleaned;
}

function extractCustomerEmail(row) {
  const direct = String(row?.email ?? '').trim();
  if (direct && EMAIL_ADDRESS.test(direct)) return direct;
  const fromContact = String(row?.contact ?? '').match(/[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+/);
  return fromContact ? fromContact[0] : '';
}

function sourceFor(payload, owner) {
  if (!owner) return 'Website';
  const source = payload.source;
  if (!SOURCES.has(source)) throw new HttpError('Choose where the booking came from.');
  return source;
}

function parseRentalDates(payload, allowPast = false) {
  const { start, end } = parseFields(payload, { start: 10, end: 10 });
  if (!isIsoDate(start) || !isIsoDate(end)) {
    throw new HttpError('Choose valid rental dates with the event inside the rental period.');
  }
  const rawEvent = payload.event == null ? '' : payload.event;
  if (typeof rawEvent !== 'string' || rawEvent.trim().length > 10) {
    throw new HttpError('Check the event field.');
  }
  const event = rawEvent.trim();
  if (event) {
    if (!isIsoDate(event) || event < start || event > end) {
      throw new HttpError('Choose valid rental dates with the event inside the rental period.');
    }
  }
  const today = manilaNowParts().date;
  if (start > end || (!allowPast && start < today)) {
    throw new HttpError('Choose valid rental dates with the event inside the rental period.');
  }
  return { start, end, event };
}

function parseMakeupTimes(payload) {
  const { slot, until } = parseFields(payload, { slot: 16, until: 16 });
  if (!isIsoDateTime(slot) || !isIsoDateTime(until)) {
    throw new HttpError('Choose a valid date and time in the Philippines.');
  }
  if (until <= slot) throw new HttpError('Makeup must end after it starts.');
  return { slot, until };
}

function parseRentalMeta(payload, { catalog, owner = false, itemId = null, existing = null } = {}) {
  const today = manilaNowParts().date;
  if (!owner) {
    return {
      booked_on: today,
      rental_price: catalogPrice(catalog, itemId),
      down_payment_status: 'unverified',
      deposit_status: 'unverified',
      handed_over: 1,
    };
  }

  let booked_on = existing ? existing.booked_on : today;
  if ('booked_on' in payload) {
    const raw = payload.booked_on;
    if (raw === null || raw === '') {
      booked_on = existing ? existing.booked_on : today;
    } else if (typeof raw === 'string' && isIsoDate(raw.trim())) {
      booked_on = raw.trim();
    } else {
      throw new HttpError('Choose a valid booking date.');
    }
  }

  let rental_price = existing ? existing.rental_price : catalogPrice(catalog, itemId);
  if ('rental_price' in payload) {
    const raw = payload.rental_price;
    if (raw === null || raw === '') {
      rental_price = null;
    } else if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 1000000) {
      rental_price = raw;
    } else if (typeof raw === 'string' && /^([1-9][0-9]{0,5}|1000000)$/.test(raw.trim())) {
      rental_price = Number(raw.trim());
    } else {
      throw new HttpError('Enter a valid rental price in pesos, or leave it blank.');
    }
  }

  let down_payment_status = existing ? existing.down_payment_status : 'unverified';
  if ('down_payment_status' in payload) {
    if (!DOWN_STATES.has(payload.down_payment_status)) {
      throw new HttpError('Choose a valid down payment status.');
    }
    down_payment_status = payload.down_payment_status;
  }

  let deposit_status = existing ? existing.deposit_status : 'unverified';
  if ('deposit_status' in payload) {
    if (!DEPOSIT_STATES.has(payload.deposit_status)) {
      throw new HttpError('Choose a valid security deposit status.');
    }
    deposit_status = payload.deposit_status;
  }

  let handed_over = existing ? existing.handed_over : 1;
  if ('handed_over' in payload) {
    const raw = payload.handed_over;
    if (raw === true || raw === 1 || raw === '1' || raw === 'true' || raw === 'on') handed_over = 1;
    else if (raw === false || raw === 0 || raw === '0' || raw === 'false' || raw === '') handed_over = 0;
    else throw new HttpError('Choose whether the items have been handed over.');
  }

  return { booked_on, rental_price, down_payment_status, deposit_status, handed_over };
}

function rentalConflictSql(wantedCount, excludeClause = '') {
  const ph = Array(wantedCount).fill('?').join(',');
  return (
    `EXISTS (SELECT 1 FROM requests AS other WHERE other.confirmed=1${excludeClause} AND other.start<=? AND other.end>=? ` +
    `AND (other.item IN (${ph}) OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(other.accessories) THEN other.accessories ELSE '[]' END) AS je WHERE je.value IN (${ph}))))`
  );
}

async function checkRentalConflict(db, catalog, row, exclude = 0) {
  const accList = storedAccessories(catalog, row.accessories, row.item);
  const wanted = [row.item, ...accList];
  const { results } = await db
    .prepare('SELECT item,start,end,accessories FROM requests WHERE confirmed=1 AND id!=? AND start<=? AND end>=?')
    .bind(exclude, row.end, row.start)
    .all();
  for (const other of results) {
    const taken = new Set([other.item, ...storedAccessories(catalog, other.accessories, other.item)]);
    for (const pieceId of wanted) {
      if (taken.has(pieceId)) {
        const name = catalog.get(pieceId)?.[1] ?? pieceId;
        const nxt = addDaysIso(other.end, 1);
        if (pieceId === row.item) {
          throw new HttpError(`${name} is already reserved from ${other.start} to ${other.end} (next available ${nxt}).`);
        }
        throw new HttpError(`${name} is already reserved from ${other.start} to ${other.end} (next available ${nxt}). Choose other dates or uncheck it.`);
      }
    }
  }
}

async function checkMakeupConflict(db, row, exclude = 0) {
  const limit = row.until || addMinutesIso(row.slot, 1);
  const hit = await db
    .prepare(`SELECT 1 FROM appointments WHERE confirmed=1 AND id!=? AND slot<? AND ${MAKEUP_END}>? LIMIT 1`)
    .bind(exclude, limit, row.slot)
    .first();
  if (hit) throw new HttpError('That time overlaps a confirmed makeup appointment.');
}

async function saveRental(db, catalog, payload, owner = false) {
  const base = parseFields(payload, { item: 40, size: 16, name: 100, contact: 160, message: 1000 });
  const cat = catalog.get(base.item);
  if (!cat || base.size !== cat[3]) throw new HttpError('Choose a listed garment and size.');
  const dates = parseRentalDates(payload, owner);
  const meta = parseRentalMeta(payload, { catalog, owner, itemId: base.item });
  const accessoriesList = parseAccessories(catalog, payload.accessories, base.item);
  const email = parseOptionalEmail(payload.email ?? '');
  const row = {
    ...base,
    email,
    ...dates,
    ...meta,
    accessories: JSON.stringify(accessoriesList),
    accessoriesList,
    source: sourceFor(payload, owner),
    confirmed: owner ? 1 : 0,
  };
  await checkRentalConflict(db, catalog, row);
  const wanted = [row.item, ...accessoriesList];
  const res = await db
    .prepare(
      'INSERT INTO requests (item,size,start,end,event,name,contact,email,message,source,confirmed,booked_on,rental_price,down_payment_status,deposit_status,handed_over,accessories) ' +
      'SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT ' + rentalConflictSql(wanted.length)
    )
    .bind(
      row.item, row.size, row.start, row.end, row.event,
      row.name, row.contact, row.email, row.message, row.source, row.confirmed,
      row.booked_on, row.rental_price, row.down_payment_status, row.deposit_status, row.handed_over, row.accessories,
      row.end, row.start, ...wanted, ...wanted
    )
    .run();
  if (!res.meta.changes) {
    await checkRentalConflict(db, catalog, row);
    throw new HttpError('This piece was just reserved for those dates. Please pick another date.', 409);
  }
  return { id: Number(res.meta.last_row_id), row };
}

async function saveAppointment(db, payload, owner = false) {
  const base = parseFields(payload, { slot: 16, name: 100, contact: 160, message: 1000 });
  if (!isIsoDateTime(base.slot)) throw new HttpError('Choose a valid date and time in the Philippines.');
  if (!owner && base.slot <= manilaNowParts().dateTime) {
    throw new HttpError('Choose a future appointment time in the Philippines.');
  }
  const rawGuests = String(payload.guests ?? '1').trim();
  if (!/^[1-9][0-9]?$/.test(rawGuests)) throw new HttpError('Enter a group size between 1 and 99.');
  let until = null;
  if (owner) {
    const times = parseMakeupTimes(payload);
    base.slot = times.slot;
    until = times.until;
  }
  const row = {
    ...base,
    email: parseOptionalEmail(payload.email ?? ''),
    until,
    guests: Number(rawGuests),
    source: sourceFor(payload, owner),
    confirmed: owner ? 1 : 0,
  };
  await checkMakeupConflict(db, row);
  const limit = row.until || addMinutesIso(row.slot, 1);
  const res = await db
    .prepare(
      'INSERT INTO appointments (slot,until,guests,name,contact,email,message,source,confirmed) ' +
      "SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM appointments AS a2 WHERE a2.confirmed=1 AND a2.slot<? AND COALESCE(a2.until, strftime('%Y-%m-%dT%H:%M', a2.slot, '+1 hour'))>?)"
    )
    .bind(
      row.slot, row.until, row.guests, row.name, row.contact, row.email, row.message, row.source, row.confirmed,
      limit, row.slot
    )
    .run();
  if (!res.meta.changes) {
    throw new HttpError('That time overlaps a confirmed makeup appointment.', 409);
  }
  return { id: Number(res.meta.last_row_id), row };
}

async function getOpenRow(db, table, id) {
  const row = await db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first();
  if (!row || (row.confirmed !== 0 && row.confirmed !== 1)) {
    throw new HttpError('This booking is missing or closed.');
  }
  return row;
}

async function confirmRental(db, catalog, id, payload) {
  const existing = await getOpenRow(db, 'requests', id);
  const dates = parseRentalDates(payload, true);
  const meta = parseRentalMeta(payload, { catalog, owner: true, itemId: existing.item, existing });
  let message = existing.message;
  if ('message' in payload) {
    if (typeof payload.message !== 'string' || payload.message.length > 1000) throw new HttpError('Check the message field.');
    message = payload.message.trim();
  }
  const accList = 'accessories' in payload
    ? parseAccessories(catalog, payload.accessories, existing.item)
    : storedAccessories(catalog, existing.accessories, existing.item);
  const row = { ...existing, ...dates, ...meta, message, accessories: JSON.stringify(accList), accessoriesList: accList, confirmed: 1 };
  await checkRentalConflict(db, catalog, row, id);
  const wanted = [row.item, ...accList];
  const res = await db
    .prepare(
      'UPDATE requests SET confirmed=1,start=?,end=?,event=?,message=?,booked_on=?,rental_price=?,down_payment_status=?,deposit_status=?,handed_over=?,accessories=? ' +
      'WHERE id=? AND confirmed IN (0,1) AND NOT ' + rentalConflictSql(wanted.length, ' AND other.id!=?')
    )
    .bind(
      row.start, row.end, row.event, row.message, row.booked_on, row.rental_price,
      row.down_payment_status, row.deposit_status, row.handed_over, row.accessories,
      id, id, row.end, row.start, ...wanted, ...wanted
    )
    .run();
  if (!res.meta.changes) {
    await getOpenRow(db, 'requests', id);
    await checkRentalConflict(db, catalog, row, id);
    throw new HttpError('This booking conflicts with another reservation.', 409);
  }
  return row;
}

async function confirmAppointment(db, id, payload) {
  const existing = await getOpenRow(db, 'appointments', id);
  const times = parseMakeupTimes(payload);
  let message = existing.message;
  if ('message' in payload) {
    if (typeof payload.message !== 'string' || payload.message.length > 1000) throw new HttpError('Check the message field.');
    message = payload.message.trim();
  }
  const row = { ...existing, ...times, message, confirmed: 1 };
  await checkMakeupConflict(db, row, id);
  const res = await db
    .prepare(
      'UPDATE appointments SET confirmed=1,slot=?,until=?,message=? WHERE id=? AND confirmed IN (0,1) ' +
      "AND NOT EXISTS (SELECT 1 FROM appointments AS a2 WHERE a2.confirmed=1 AND a2.id!=? AND a2.slot<? AND COALESCE(a2.until, strftime('%Y-%m-%dT%H:%M', a2.slot, '+1 hour'))>?)"
    )
    .bind(row.slot, row.until, row.message, id, id, row.until, row.slot)
    .run();
  if (!res.meta.changes) {
    await getOpenRow(db, 'appointments', id);
    throw new HttpError('That time overlaps a confirmed makeup appointment.', 409);
  }
  return row;
}

async function updateBooking(db, catalog, kind, id, payload) {
  const table = TABLES[kind];
  const existing = await db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first();
  if (!existing) throw new HttpError('This booking no longer exists.');
  const row = { ...existing };

  if ('name' in payload) row.name = parseFields(payload, { name: 100 }).name;
  if ('contact' in payload) row.contact = parseFields(payload, { contact: 160 }).contact;
  if ('email' in payload) row.email = parseOptionalEmail(payload.email);
  else row.email = row.email || '';
  if ('message' in payload) {
    if (typeof payload.message !== 'string' || payload.message.length > 1000) throw new HttpError('Check the message field.');
    row.message = payload.message.trim();
  }
  if ('source' in payload) {
    if (payload.source !== 'Website' && !SOURCES.has(payload.source)) throw new HttpError('Choose a valid booking source.');
    row.source = payload.source;
  }

  if (kind === 'rental') {
    if ('item' in payload) {
      const itemId = parseFields(payload, { item: 40 }).item;
      const cat = catalog.get(itemId);
      if (!cat) throw new HttpError('Choose a listed garment or accessory.');
      row.item = itemId;
      row.size = cat[3];
    }
    const accList = 'accessories' in payload
      ? parseAccessories(catalog, payload.accessories, row.item)
      : storedAccessories(catalog, row.accessories, row.item);
    row.accessories = JSON.stringify(accList);
    if ('start' in payload || 'end' in payload || 'event' in payload) {
      Object.assign(row, parseRentalDates({
        start: payload.start ?? row.start,
        end: payload.end ?? row.end,
        event: payload.event ?? (row.event || ''),
      }, true));
    }
    Object.assign(row, parseRentalMeta(payload, { catalog, owner: true, itemId: row.item, existing: row }));
    if (row.confirmed === 1) {
      await checkRentalConflict(db, catalog, row, id);
      const wanted = [row.item, ...accList];
      const res = await db
        .prepare(
          'UPDATE requests SET item=?,size=?,start=?,end=?,event=?,name=?,contact=?,email=?,message=?,source=?,booked_on=?,rental_price=?,down_payment_status=?,deposit_status=?,handed_over=?,accessories=? ' +
          'WHERE id=? AND NOT ' + rentalConflictSql(wanted.length, ' AND other.id!=?')
        )
        .bind(
          row.item, row.size, row.start, row.end, row.event, row.name, row.contact, row.email, row.message, row.source,
          row.booked_on, row.rental_price, row.down_payment_status, row.deposit_status, row.handed_over, row.accessories,
          id, id, row.end, row.start, ...wanted, ...wanted
        )
        .run();
      if (!res.meta.changes) {
        await checkRentalConflict(db, catalog, row, id);
        throw new HttpError('This booking conflicts with another reservation.', 409);
      }
    } else {
      await db
        .prepare(
          'UPDATE requests SET item=?,size=?,start=?,end=?,event=?,name=?,contact=?,email=?,message=?,source=?,booked_on=?,rental_price=?,down_payment_status=?,deposit_status=?,handed_over=?,accessories=? WHERE id=?'
        )
        .bind(
          row.item, row.size, row.start, row.end, row.event, row.name, row.contact, row.email, row.message, row.source,
          row.booked_on, row.rental_price, row.down_payment_status, row.deposit_status, row.handed_over, row.accessories, id
        )
        .run();
    }
  } else {
    if ('guests' in payload) {
      const rawGuests = String(payload.guests ?? '').trim();
      if (!/^[1-9][0-9]?$/.test(rawGuests)) throw new HttpError('Enter a group size between 1 and 99.');
      row.guests = Number(rawGuests);
    }
    if ('slot' in payload || 'until' in payload) {
      Object.assign(row, parseMakeupTimes({
        slot: payload.slot ?? row.slot,
        until: payload.until ?? (row.until || addMinutesIso(row.slot, 60)),
      }));
    }
    if (row.confirmed === 1) {
      await checkMakeupConflict(db, row, id);
      const limit = row.until || addMinutesIso(row.slot, 1);
      const res = await db
        .prepare(
          'UPDATE appointments SET slot=?,until=?,guests=?,name=?,contact=?,email=?,message=?,source=? WHERE id=? ' +
          "AND NOT EXISTS (SELECT 1 FROM appointments AS a2 WHERE a2.confirmed=1 AND a2.id!=? AND a2.slot<? AND COALESCE(a2.until, strftime('%Y-%m-%dT%H:%M', a2.slot, '+1 hour'))>?)"
        )
        .bind(row.slot, row.until, row.guests, row.name, row.contact, row.email, row.message, row.source, id, id, limit, row.slot)
        .run();
      if (!res.meta.changes) throw new HttpError('That time overlaps a confirmed makeup appointment.', 409);
    } else {
      await db
        .prepare('UPDATE appointments SET slot=?,until=?,guests=?,name=?,contact=?,email=?,message=?,source=? WHERE id=?')
        .bind(row.slot, row.until, row.guests, row.name, row.contact, row.email, row.message, row.source, id)
        .run();
    }
  }
}

async function closeBooking(db, kind, id, action) {
  const table = TABLES[kind];
  const row = await getOpenRow(db, table, id);
  const today = manilaNowParts().date;
  if (action === 'return' && (kind !== 'rental' || row.confirmed !== 1 || row.start > today)) {
    throw new HttpError('Only a rental that has started can be marked returned.');
  }
  const status = action === 'return' ? 2 : (row.confirmed ? -1 : -2);
  await db.prepare(`UPDATE ${table} SET confirmed=? WHERE id=?`).bind(status, id).run();
  return { status, row: { ...row, confirmed: status } };
}

async function deleteBooking(db, kind, id) {
  const table = TABLES[kind];
  const res = await db.prepare(`DELETE FROM ${table} WHERE id=?`).bind(id).run();
  if (!res.meta.changes) throw new HttpError('This booking no longer exists.');
}

async function timingSafeEquals(a, b) {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(ha, hb);
  }
  const ba = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

async function isAuthorizedOwner(request, env) {
  // Strictly enforce encrypted Worker secret OWNER_KEY with constant-time comparison.
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ') && env.OWNER_KEY) {
    return timingSafeEquals(auth.slice(7).trim(), env.OWNER_KEY);
  }
  return false;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

async function sendResendEmail(env, { subject, html }) {
  if (!env.RESEND_API_KEY) {
    return { ok: false, status: 0, detail: 'RESEND_API_KEY secret is not configured in Cloudflare.' };
  }
  const to = (env.NOTIFY_EMAIL || 'kianmata1301@gmail.com').split(',').map(s => s.trim()).filter(Boolean);
  const from = env.RESEND_FROM || 'KCreation Studio <onboarding@resend.dev>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to, subject, html }),
  });
  const detail = await res.text();
  return { ok: res.ok, status: res.status, to, detail: detail.slice(0, 260) };
}

function formatTime12h(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return String(hhmm || '');
  const h24 = Number(m[1]);
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${m[2]} ${suffix}`;
}

function formatMakeupSchedulePht(slot, until) {
  const s = String(slot || '');
  const [datePart, timePart] = s.split('T');
  const startText = timePart ? `${datePart} at ${formatTime12h(timePart)}` : s;
  if (!until) return `Requested time (PHT): ${startText}`;
  const u = String(until);
  const [uDate, uTime] = u.split('T');
  const endText = uTime
    ? (uDate && uDate !== datePart ? `${uDate} at ${formatTime12h(uTime)}` : formatTime12h(uTime))
    : u;
  return `Requested time (PHT): ${startText} until ${endText}`;
}

async function sendNotificationEmail(env, catalog, origin, kind, id, row) {
  const deskUrl = `${origin}/owner`;
  const isRental = kind === 'rental';
  const pieceLabel = isRental ? `${catalog.get(row.item)?.[1] ?? row.item} (${row.size})` : `Makeup for ${row.guests} ${row.guests === 1 ? 'person' : 'people'}`;
  const subject = isRental
    ? `[KCreation] New Rental Request #${id}: ${pieceLabel}`
    : `[KCreation] New Makeup Request #${id}: ${row.name}`;

  const scheduleLine = isRental
    ? `Pickup: ${row.start} | Return: ${row.end}${row.event ? ` | Event: ${row.event}` : ''}`
    : formatMakeupSchedulePht(row.slot);

  const accNames = isRental && Array.isArray(row.accessoriesList) && row.accessoriesList.length
    ? row.accessoriesList.map(accId => catalog.get(accId)?.[1] ?? accId)
    : [];

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#181916;line-height:1.5;">
      <div style="background:#181916;color:#f6f2e9;padding:18px 22px;border-radius:8px 8px 0 0;">
        <strong style="color:#d8b879;font-size:18px;">KCreation Studio Desk</strong>
        <div style="font-size:13px;color:#cfc7b4;margin-top:4px;">${isRental ? 'Rental Request Received' : 'New Makeup Appointment Request'} #${id}</div>
      </div>
      <div style="border:1px solid #e4dfd3;border-top:0;padding:20px 22px;border-radius:0 0 8px 8px;background:#ffffff;">
        <h2 style="margin:0 0 12px;font-size:18px;">${escapeHtml(pieceLabel)}</h2>
        ${accNames.length ? `<p style="margin:0 0 8px;"><strong>Requested accessories:</strong> ${escapeHtml(accNames.join(', '))} <span style="color:#6c6659;">(included with outfit, confirm compatibility in Studio Desk)</span></p>` : ''}
        <p style="margin:0 0 8px;"><strong>Client:</strong> ${escapeHtml(row.name)}</p>
        <p style="margin:0 0 8px;"><strong>Contact:</strong> ${escapeHtml(row.contact)}</p>
        ${row.email ? `<p style="margin:0 0 8px;"><strong>Email:</strong> ${escapeHtml(row.email)}</p>` : ''}
        <p style="margin:0 0 8px;"><strong>Schedule:</strong> ${escapeHtml(scheduleLine)}</p>
        ${row.message ? `<p style="margin:0 0 12px;"><strong>Notes:</strong> ${escapeHtml(row.message).replace(/\n/g, '<br>')}</p>` : ''}
        ${isRental ? `<p style="margin:12px 0;padding:10px 12px;background:#fef5e4;border:1px solid #edd29a;border-radius:6px;font-size:13px;"><strong>Payment reminder:</strong> Down payment (₱500) and refundable security deposit (₱1,000) are unverified until you confirm receipt.</p>` : ''}
        <a href="${escapeHtml(deskUrl)}" style="display:inline-block;margin-top:8px;padding:10px 18px;background:#181916;color:#f6f2e9;text-decoration:none;border-radius:6px;font-weight:bold;">Open Studio Desk</a>
      </div>
    </div>`;

  try {
    const out = await sendResendEmail(env, { subject, html });
    console.log(JSON.stringify({ event: out.ok ? 'email_sent' : 'email_failed', status: out.status, kind, id, detail: out.detail }));
  } catch (err) {
    console.error(JSON.stringify({ event: 'email_error', kind, id, error: err instanceof Error ? err.message : String(err) }));
  }
}

async function sendAppsScriptEmail(env, { to, subject, html, text }) {
  if (!env.APPS_SCRIPT_URL) return { ok: false, status: 0, skipped: true, detail: 'APPS_SCRIPT_URL not set.' };
  if (!to) return { ok: false, status: 0, skipped: true, detail: 'No customer email provided.' };
  const replyTo = (env.NOTIFY_EMAIL || 'kianmata1301@gmail.com').split(',').map(s => s.trim()).find(Boolean) || 'kianmata1301@gmail.com';
  const res = await fetch(env.APPS_SCRIPT_URL, {
    method: 'POST',
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: env.APPS_SCRIPT_SECRET || '',
      to,
      subject,
      html,
      text,
      senderName: 'Kian Carlos Mata (KCreation)',
      replyTo,
    }),
  });
  const parsed = await res.json().catch(() => null);
  const ok = res.ok && parsed?.ok === true;
  return { ok, status: res.status, detail: ok ? '' : 'Apps Script did not acknowledge the send.' };
}

function buildCustomerEmail(catalog, origin, kind, id, row, eventType) {
  const ref = bookingRef(kind, id);
  const isRental = kind === 'rental';
  const pieceLabel = isRental
    ? `${catalog.get(row.item)?.[1] ?? row.item} (${row.size})`
    : `Makeup for ${row.guests} ${row.guests === 1 ? 'person' : 'people'}`;
  const accIds = isRental ? storedAccessories(catalog, row.accessoriesList || row.accessories, row.item) : [];
  const accNames = accIds.map(a => catalog.get(a)?.[1] ?? a);
  const statusUrl = `${origin}/?check=${encodeURIComponent(ref)}`;
  const firstName = String(row.name || 'Client').trim().split(/\s+/)[0] || 'Client';

  const copy = {
    received: {
      badge: `Request received (${ref})`,
      subject: `KCreation booking request received (${ref})`,
      intro: `Thank you for reaching out to KCreation. Your ${isRental ? 'rental' : 'makeup appointment'} request has been received, and Kian will review availability and confirm with you shortly.`,
    },
    confirmed: {
      badge: `Booking confirmed (${ref})`,
      subject: `KCreation booking confirmed (${ref})`,
      intro: `Your ${isRental ? 'rental booking' : 'makeup appointment'} has been confirmed by Kian. Here is a summary of your studio schedule:`,
    },
    declined: {
      badge: `Request update (${ref})`,
      subject: `KCreation booking update (${ref})`,
      intro: `Thank you for your interest in KCreation. Unfortunately, your ${isRental ? 'rental' : 'makeup'} request (${ref}) could not be accommodated for the requested dates or time. Feel free to reply to this email anytime to look at open dates.`,
    },
    cancelled: {
      badge: `Booking cancelled (${ref})`,
      subject: `KCreation booking update (${ref})`,
      intro: `Your ${isRental ? 'rental booking' : 'makeup appointment'} (${ref}) has been marked cancelled in our studio calendar. Reply directly to this email if you would like to reschedule.`,
    },
  }[eventType];

  const scheduleLine = isRental
    ? `Pickup: ${row.start} | Return: ${row.end}${row.event ? ` | Event: ${row.event}` : ''}`
    : formatMakeupSchedulePht(row.slot, row.until);

  const rentalReminderText = isRental && (eventType === 'received' || eventType === 'confirmed')
    ? 'Rental reminder: A ₱500 down payment reserves your booking, plus a separate ₱1,000 refundable security deposit returned once items are brought back within 3 calendar days after your event.'
    : '';
  const rentalPaymentLine = rentalReminderText
    ? `<p style="margin:14px 0 0;padding:10px 12px;background:#faf6ec;border-left:3px solid #d8b879;font-size:13px;color:#3d2f14;"><strong>Rental reminder:</strong> A ₱500 down payment reserves your booking, plus a separate ₱1,000 refundable security deposit returned once items are brought back within 3 calendar days after your event.</p>`
    : '';

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#181916;line-height:1.6;border-top:3px solid #d8b879;padding-top:16px;">
      <div style="margin-bottom:14px;">
        <span style="font-family:Georgia,serif;font-size:18px;font-weight:bold;color:#181916;letter-spacing:0.04em;">KC · KCreation</span>
        <span style="display:block;font-size:12px;color:#6c6659;margin-top:2px;">${escapeHtml(copy.badge)}</span>
      </div>
      <p style="margin:0 0 10px;font-size:15px;">Hi ${escapeHtml(firstName)},</p>
      <p style="margin:0 0 14px;font-size:14px;color:#2c2b26;">${escapeHtml(copy.intro)}</p>
      <div style="background:#faf8f4;border:1px solid #e4dfd3;border-radius:6px;padding:12px 15px;font-size:14px;">
        <p style="margin:0 0 5px;"><strong>${isRental ? 'Piece' : 'Service'}:</strong> ${escapeHtml(pieceLabel)}</p>
        ${accNames.length ? `<p style="margin:0 0 5px;"><strong>Accessories:</strong> ${escapeHtml(accNames.join(', '))}</p>` : ''}
        <p style="margin:0 0 5px;"><strong>Schedule:</strong> ${escapeHtml(scheduleLine)}</p>
        <p style="margin:0;"><strong>Reference:</strong> ${escapeHtml(ref)}</p>
      </div>
      ${rentalPaymentLine}
      <p style="margin:16px 0 0;font-size:14px;color:#2c2b26;">You can check your live booking status anytime here: <a href="${escapeHtml(statusUrl)}" style="color:#7d5c1c;font-weight:bold;text-decoration:underline;">Check booking status (${escapeHtml(ref)})</a></p>
      <p style="margin:18px 0 0;font-size:13px;color:#555147;">Best regards,<br>Kian Carlos Mata<br>KCreation Studio</p>
    </div>`;

  const text = [
    `KC · KCreation — ${copy.badge}`,
    '',
    `Hi ${firstName},`,
    '',
    copy.intro,
    '',
    `${isRental ? 'Piece' : 'Service'}: ${pieceLabel}`,
    accNames.length ? `Accessories: ${accNames.join(', ')}` : '',
    `Schedule: ${scheduleLine}`,
    `Reference: ${ref}`,
    rentalReminderText ? '' : '',
    rentalReminderText,
    '',
    `Check live booking status: ${statusUrl}`,
    '',
    'Best regards,',
    'Kian Carlos Mata',
    'KCreation Studio',
  ].filter((line, idx, arr) => !(line === '' && (arr[idx - 1] === '' || idx === 0))).join('\n');

  return { subject: copy.subject, html, text };
}

async function sendCustomerEmail(env, catalog, origin, kind, id, row, eventType) {
  const to = extractCustomerEmail(row);
  if (!to || !env.APPS_SCRIPT_URL) return;
  try {
    const emailData = buildCustomerEmail(catalog, origin, kind, id, row, eventType);
    const out = await sendAppsScriptEmail(env, { to, ...emailData });
    console.log(JSON.stringify({
      event: out.ok ? 'customer_email_sent' : 'customer_email_failed',
      eventType,
      status: out.status,
      kind,
      id,
      detail: out.detail,
    }));
  } catch (err) {
    console.error(JSON.stringify({
      event: 'customer_email_error',
      eventType,
      kind,
      id,
      error: err instanceof Error ? err.message : String(err),
    }));
  }
}

function bookingRef(kind, id) {
  return `KC-${kind === 'rental' ? 'R' : 'M'}${id}`;
}

function normalizeContactToken(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function verifyContactMatch(storedContact, provided) {
  const rawStored = String(storedContact ?? '').trim().toLowerCase();
  const rawProvided = String(provided ?? '').trim().toLowerCase();
  const b = normalizeContactToken(rawProvided);
  if (!rawStored || b.length < 4) return false;

  const emailMatch = rawStored.match(/([^\s@,;<>]+)@([^\s@,;<>]+\.[^\s@,;<>]+)/);
  if (emailMatch) {
    const fullEmail = normalizeContactToken(emailMatch[0]);
    const localPart = normalizeContactToken(emailMatch[1]);
    if (rawProvided.includes('@')) {
      return Boolean(fullEmail) && b === fullEmail;
    }
    if (!localPart) return false;
    if (b === localPart) return true;
    return localPart.length >= 6 && localPart.endsWith(b);
  }

  const a = normalizeContactToken(rawStored);
  if (!a) return false;
  return a === b || a.endsWith(b);
}

async function lookupBookingStatus(db, catalog, refRaw, verifyRaw) {
  const m = /^\s*(?:KC-)?([RM])-?(\d{1,10})\s*$/i.exec(String(refRaw ?? ''));
  if (!m) throw new HttpError('Enter a valid booking reference like KC-R2 or KC-M1.', 404);
  const kind = m[1].toUpperCase() === 'R' ? 'rental' : 'makeup';
  const id = Number(m[2]);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError('Enter a valid booking reference like KC-R2 or KC-M1.', 404);
  const row = kind === 'makeup'
    ? await db.prepare(`SELECT *, ${MAKEUP_END} AS estimated_end FROM appointments WHERE id=?`).bind(id).first()
    : await db.prepare('SELECT * FROM requests WHERE id=?').bind(id).first();
  if (!row || !(verifyContactMatch(row.contact, verifyRaw) || verifyContactMatch(row.email, verifyRaw))) {
    throw new HttpError('No matching booking found. Double-check your reference code and the last 4 digits of your phone or email.', 404);
  }
  const codeMap = { 0: 'pending', 1: 'confirmed', 2: 'returned', '-1': 'cancelled', '-2': 'declined' };
  const status_code = codeMap[row.confirmed] || 'pending';
  if (kind === 'rental') {
    const labelMap = {
      pending: 'Rental Request Received',
      confirmed: 'Booking Confirmed',
      returned: 'Returned',
      cancelled: 'Booking Cancelled',
      declined: 'Request Declined',
    };
    const accIds = storedAccessories(catalog, row.accessories, row.item);
    return {
      ref: bookingRef('rental', id),
      kind: 'rental',
      status_code,
      status_label: labelMap[status_code],
      piece: catalog.get(row.item)?.[1] ?? row.item,
      size: row.size,
      accessories: accIds.map(a => catalog.get(a)?.[1] ?? a),
      start: row.start,
      end: row.end,
      event: row.event || '',
      rental_price: row.rental_price,
      down_payment_status: row.down_payment_status,
      deposit_status: row.deposit_status,
      handed_over: Boolean(row.handed_over),
    };
  }
  const labelMap = {
    pending: 'Pending Confirmation',
    confirmed: 'Appointment Confirmed',
    cancelled: 'Appointment Cancelled',
    declined: 'Request Declined',
  };
  return {
    ref: bookingRef('makeup', id),
    kind: 'makeup',
    status_code,
    status_label: labelMap[status_code],
    guests: row.guests,
    slot: row.slot,
    until: row.until || row.estimated_end,
  };
}

async function readJsonBody(request) {
  const ct = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (ct !== 'application/json') throw new HttpError('Unsupported content type.', 403);

  const clHeader = request.headers.get('Content-Length');
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > MAX_BODY_BYTES) {
      throw new HttpError('Invalid request size.', 413);
    }
  }
  if (!request.body) throw new HttpError('Invalid request size.', 400);

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new HttpError('Invalid request size.', 413);
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError('Invalid request.', 400);
  }
  if (total === 0) throw new HttpError('Invalid request size.', 400);

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let parsed;
  try {
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(combined);
    if (!raw.trim()) throw new HttpError('Invalid request size.', 400);
    parsed = JSON.parse(raw);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError('Invalid request.', 400);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError('Invalid request.', 400);
  }
  return parsed;
}

async function verifyTurnstile(request, env, payload, expectedAction) {
  // Conditional activation: remains dormant until TURNSTILE_SECRET_KEY is configured in Cloudflare secrets.
  if (!env.TURNSTILE_SECRET_KEY) return;

  const token = payload['cf-turnstile-response'];
  if (typeof token !== 'string' || !token.length || token.length > 2048) {
    throw new HttpError('Please complete the verification check and try again.', 403);
  }
  const allowedHostnames = new Set(
    (env.TURNSTILE_HOSTNAMES || '')
      .split(',')
      .map(h => h.trim())
      .filter(Boolean)
  );
  if (!allowedHostnames.has(new URL(request.url).hostname)) {
    throw new HttpError('Security verification is unavailable on this site.', 403);
  }

  let result;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET_KEY,
        response: token,
        ...(request.headers.get('CF-Connecting-IP') ? { remoteip: getClientIp(request) } : {}),
      }),
    });
    if (!r.ok) throw new Error(`siteverify ${r.status}`);
    result = await r.json();
  } catch {
    throw new HttpError('Security verification could not be completed. Please try again.', 403);
  }

  if (
    result?.success !== true ||
    result.action !== expectedAction ||
    !allowedHostnames.has(result.hostname)
  ) {
    throw new HttpError('Security verification failed. Please try again.', 403);
  }
}

async function authorizeOwnerOrReject(request, env) {
  const ip = getClientIp(request);
  checkRateLimit('owner_auth_fail', ip, 8, 15 * 60_000);
  const auth = request.headers.get('Authorization') || '';
  if (await isAuthorizedOwner(request, env)) {
    clearRateHits('owner_auth_fail', ip);
    return;
  }
  const hasCandidate = auth.startsWith('Bearer ') && auth.slice(7).trim().length > 0;
  if (hasCandidate) {
    recordRateHit('owner_auth_fail', ip, 15 * 60_000);
  }
  const msg = hasCandidate
    ? 'Incorrect owner passcode. Please try again.'
    : 'Sign in with your Studio Desk passcode to continue.';
  throw new HttpError(msg, 401);
}

function handleRouteError(pathname, err) {
  if (err instanceof HttpError) {
    return json(err.status, { message: err.message }, err.headers);
  }
  console.error(JSON.stringify({
    event: 'internal_error',
    path: pathname,
    error: err instanceof Error ? err.message : String(err),
  }));
  return json(500, { message: 'Something went wrong. Please try again shortly.' });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    // Public availability endpoint (expands paired accessories so both standalone & bundled rentals show live availability)
    if (request.method === 'GET' && pathname === '/availability') {
      try {
        const [catalog, { results }] = await Promise.all([
          getCatalog(env, url.origin),
          env.DB.prepare('SELECT item,size,start,end,handed_over,accessories FROM requests WHERE confirmed=1').all(),
        ]);
        const expanded = [];
        for (const row of results) {
          expanded.push({
            item: row.item,
            size: row.size,
            start: row.start,
            end: row.end,
            handed_over: row.handed_over,
            bundled_with: null,
          });
          for (const accId of storedAccessories(catalog, row.accessories, row.item)) {
            expanded.push({
              item: accId,
              size: catalog.get(accId)?.[3] ?? 'One size',
              start: row.start,
              end: row.end,
              handed_over: row.handed_over,
              bundled_with: row.item,
            });
          }
        }
        return json(200, expanded);
      } catch (err) {
        return handleRouteError(pathname, err);
      }
    }

    // Public private-verified booking status lookup (requires ref + contact verification)
    if (request.method === 'GET' && pathname === '/status') {
      try {
        const ip = getClientIp(request);
        checkRateLimit('status_lookup', ip, 20, 10 * 60_000);
        recordRateHit('status_lookup', ip, 10 * 60_000);
        const catalog = await getCatalog(env, url.origin);
        const info = await lookupBookingStatus(env.DB, catalog, url.searchParams.get('ref'), url.searchParams.get('verify'));
        return json(200, info);
      } catch (err) {
        return handleRouteError(pathname, err);
      }
    }

    // Owner API: GET /owner/bookings
    if (request.method === 'GET' && pathname === '/owner/bookings') {
      try {
        await authorizeOwnerOrReject(request, env);
        const [catalog, rentals, makeup] = await Promise.all([
          getCatalog(env, url.origin),
          env.DB.prepare('SELECT * FROM requests ORDER BY id DESC').all(),
          env.DB.prepare(`SELECT *, ${MAKEUP_END} AS estimated_end FROM appointments ORDER BY id DESC`).all(),
        ]);
        const normalizedRentals = rentals.results.map(r => ({
          ...r,
          accessories: storedAccessories(catalog, r.accessories, r.item),
        }));
        return json(200, { rentals: normalizedRentals, makeup: makeup.results });
      } catch (err) {
        return handleRouteError(pathname, err);
      }
    }

    // Mutating POST routes
    if (request.method === 'POST' && (pathname === '/request' || pathname === '/appointment' || pathname === '/owner/bookings')) {
      try {
        const origin = request.headers.get('Origin');
        if (origin && origin !== url.origin) {
          throw new HttpError('Cross-origin request blocked.', 403);
        }
        const isOwner = pathname === '/owner/bookings';
        if (isOwner) {
          await authorizeOwnerOrReject(request, env);
        } else {
          const ip = getClientIp(request);
          checkRateLimit('public_submit', ip, 6, 15 * 60_000);
          recordRateHit('public_submit', ip, 15 * 60_000);
        }

        const payload = await readJsonBody(request);
        const catalog = await getCatalog(env, url.origin);
        if (isOwner) {
          if (payload.action === 'test_email') {
            const deskUrl = `${url.origin}/owner`;
            const out = await sendResendEmail(env, {
              subject: '[KCreation] Studio Desk Test Email Alert',
              html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#181916;"><div style="background:#181916;color:#f6f2e9;padding:16px 20px;border-radius:8px 8px 0 0;"><strong style="color:#d8b879;">KCreation Studio Desk</strong></div><div style="border:1px solid #e4dfd3;border-top:0;padding:18px 20px;border-radius:0 0 8px 8px;"><p>Your Cloudflare Worker email notifications are working. New customer rental and makeup requests will be delivered here immediately.</p><a href="${escapeHtml(deskUrl)}" style="display:inline-block;padding:9px 16px;background:#181916;color:#f6f2e9;text-decoration:none;border-radius:6px;font-weight:bold;">Open Studio Desk</a></div></div>`,
            });
            console.log(JSON.stringify({ event: 'test_email', ok: out.ok, status: out.status, detail: out.detail }));
            if (!out.ok) {
              throw new HttpError(`Test email failed (${out.status || 'config'}): ${out.detail}`, 400);
            }
            return json(200, { message: `Test email sent to ${out.to.join(', ')}.` });
          }
          const { kind, action } = parseFields(payload, { kind: 10, action: 10 });
          if (!(kind in TABLES) || !['add', 'confirm', 'edit', 'delete', 'cancel', 'return'].includes(action)) {
            throw new HttpError('Invalid booking action.');
          }
          if (action === 'add') {
            const saved = kind === 'rental'
              ? await saveRental(env.DB, catalog, payload, true)
              : await saveAppointment(env.DB, payload, true);
            const label = kind === 'rental' ? `Booking Confirmed (#${saved.id}) added.` : `Booking #${saved.id} added.`;
            console.log(JSON.stringify({ event: 'owner_add', kind, id: saved.id }));
            return json(200, { id: saved.id, message: label });
          }
          const id = payload.id;
          if (!Number.isInteger(id) || id <= 0) throw new HttpError('Invalid booking reference.');
          if (action === 'confirm') {
            const confirmedRow = kind === 'rental'
              ? await confirmRental(env.DB, catalog, id, payload)
              : await confirmAppointment(env.DB, id, payload);
            const label = kind === 'rental' ? `Booking Confirmed (#${id}).` : `Booking #${id} confirmed.`;
            console.log(JSON.stringify({ event: 'owner_confirm', kind, id }));
            ctx.waitUntil(sendCustomerEmail(env, catalog, url.origin, kind, id, confirmedRow, 'confirmed'));
            return json(200, { id, message: label });
          }
          if (action === 'edit') {
            await updateBooking(env.DB, catalog, kind, id, payload);
            console.log(JSON.stringify({ event: 'owner_edit', kind, id }));
            return json(200, { id, message: `Booking #${id} updated.` });
          }
          if (action === 'delete') {
            await deleteBooking(env.DB, kind, id);
            console.log(JSON.stringify({ event: 'owner_delete', kind, id }));
            return json(200, { id, message: `Booking #${id} deleted.` });
          }
          const { status: st, row: closedRow } = await closeBooking(env.DB, kind, id, action);
          console.log(JSON.stringify({ event: 'owner_close', kind, id, status: st }));
          if (st === -2 || st === -1) {
            ctx.waitUntil(sendCustomerEmail(env, catalog, url.origin, kind, id, closedRow, st === -2 ? 'declined' : 'cancelled'));
          }
          return json(200, { message: { 2: 'Rental marked returned.', '-1': 'Booking cancelled.', '-2': 'Request declined.' }[st] });
        }

        // Public customer booking submission
        await verifyTurnstile(request, env, payload, pathname === '/request' ? 'rental_request' : 'makeup_request');
        if (pathname === '/request') {
          const { id, row } = await saveRental(env.DB, catalog, payload, false);
          const ref = bookingRef('rental', id);
          console.log(JSON.stringify({ event: 'customer_rental_request', id, ref, item: row.item }));
          ctx.waitUntil(Promise.all([
            sendNotificationEmail(env, catalog, url.origin, 'rental', id, row),
            sendCustomerEmail(env, catalog, url.origin, 'rental', id, row, 'received'),
          ]));
          return json(201, {
            id,
            ref,
            status_label: 'Rental Request Received',
            message: `Rental Request Received (${ref}). Kian will review availability, verify any deposit separately, and confirm your booking.`,
          });
        }
        const { id, row } = await saveAppointment(env.DB, payload, false);
        const ref = bookingRef('makeup', id);
        console.log(JSON.stringify({ event: 'customer_makeup_request', id, ref, guests: row.guests }));
        ctx.waitUntil(Promise.all([
          sendNotificationEmail(env, catalog, url.origin, 'makeup', id, row),
          sendCustomerEmail(env, catalog, url.origin, 'makeup', id, row, 'received'),
        ]));
        return json(201, { id, ref, message: `Request ${ref} received. Kian will confirm your appointment shortly.` });
      } catch (err) {
        return handleRouteError(pathname, err);
      }
    }

    // Serve static assets (HTML, CSS, JS, 3D WebP cutouts, MP4 films)
    return env.ASSETS.fetch(request);
  },
};
