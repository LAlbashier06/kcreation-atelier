-- KCreation Atelier · Cloudflare D1 (SQLite) Schema
-- Matches local studio.py SQLite tables 1:1 so local preview and Cloudflare D1 stay identical.

CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item TEXT NOT NULL,
  size TEXT NOT NULL,
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  event TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  confirmed INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'Website',
  booked_on TEXT,
  rental_price INTEGER,
  down_payment_status TEXT NOT NULL DEFAULT 'unverified',
  deposit_status TEXT NOT NULL DEFAULT 'unverified',
  handed_over INTEGER NOT NULL DEFAULT 1,
  accessories TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slot TEXT NOT NULL,
  until TEXT,
  guests INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  confirmed INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'Website'
);

CREATE INDEX IF NOT EXISTS idx_requests_avail ON requests (confirmed, item, size, start, end);
CREATE INDEX IF NOT EXISTS idx_appointments_avail ON appointments (confirmed, slot, until);
