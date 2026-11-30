from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
import argparse, json, os, re, secrets, sqlite3, threading, webbrowser

ROOT = Path(__file__).resolve().parent
CATALOG = {r[0]: r for r in json.loads((ROOT/'catalog.json').read_text(encoding='utf-8-sig'))}
DB = Path(os.environ.get('KCREATION_PREVIEW_DB', Path(os.environ.get('LOCALAPPDATA', Path.home()))/'KCreationPreview'/'requests.sqlite'))
MANILA = timezone(timedelta(hours=8))

OWNER_KEY = os.environ.get('KCREATION_OWNER_KEY') or secrets.token_urlsafe(32)
SOURCES = ('Messenger', 'Facebook page', 'Gmail / Email', 'Instagram', 'TikTok', 'Text', 'In person', 'Phone', 'Other')
DOWN_PAYMENT_STATES = ('unverified', 'received')
DEPOSIT_STATES = ('unverified', 'received', 'returned')
TABLES = {'rental': 'requests', 'makeup': 'appointments'}
# shortcut: older appointments had only a start time, review their one-hour estimates in the owner calendar.
MAKEUP_END = "COALESCE(until, strftime('%Y-%m-%dT%H:%M', slot, '+1 hour'))"


def catalog_price(item_id):
    entry = CATALOG.get(item_id)
    if entry and len(entry) > 6 and isinstance(entry[6], int) and not isinstance(entry[6], bool) and entry[6] > 0:
        return entry[6]
    return None


def parse_accessories(raw, *, exclude_item=None):
    if raw is None or raw == '':
        return []
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            raise ValueError('Choose valid accessories from the KCreation catalog.') from None
    if not isinstance(raw, list) or len(raw) > 20:
        raise ValueError('Choose valid accessories from the KCreation catalog.')
    out = []
    seen = set()
    for entry in raw:
        if not isinstance(entry, str):
            raise ValueError('Choose valid accessories from the KCreation catalog.')
        acc_id = entry.strip()
        if not acc_id or acc_id == exclude_item or acc_id in seen:
            continue
        cat = CATALOG.get(acc_id)
        if not cat or cat[2] != 'Accessories':
            raise ValueError('Choose valid accessories from the KCreation catalog.')
        seen.add(acc_id)
        out.append(acc_id)
    return out


def stored_accessories(raw, *, exclude_item=None):
    try:
        return parse_accessories(raw, exclude_item=exclude_item)
    except ValueError:
        return []


def next_day_iso(iso_day):
    return (date.fromisoformat(iso_day) + timedelta(days=1)).isoformat()


def connect():
    DB.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    with db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY,item TEXT,size TEXT,start TEXT,end TEXT,event TEXT,name TEXT,contact TEXT,message TEXT,confirmed INTEGER DEFAULT 0)')
        db.execute('CREATE TABLE IF NOT EXISTS appointments (id INTEGER PRIMARY KEY,slot TEXT,name TEXT,contact TEXT,message TEXT,confirmed INTEGER DEFAULT 0)')
        for table, additions in (
            ('requests', {
                'source': "TEXT NOT NULL DEFAULT 'Website'",
                'booked_on': 'TEXT',
                'rental_price': 'INTEGER',
                'down_payment_status': "TEXT NOT NULL DEFAULT 'unverified'",
                'deposit_status': "TEXT NOT NULL DEFAULT 'unverified'",
                'handed_over': 'INTEGER NOT NULL DEFAULT 1',
                'accessories': "TEXT NOT NULL DEFAULT '[]'",
                'email': "TEXT NOT NULL DEFAULT ''",
            }),
            ('appointments', {'source': "TEXT NOT NULL DEFAULT 'Website'", 'until': 'TEXT',
                              'guests': 'INTEGER NOT NULL DEFAULT 1',
                              'email': "TEXT NOT NULL DEFAULT ''"}),
        ):
            columns = {row['name'] for row in db.execute(f'PRAGMA table_info({table})')}
            for name, definition in additions.items():
                if name not in columns:
                    db.execute(f'ALTER TABLE {table} ADD COLUMN {name} {definition}')
    return db


def fields(payload, limits):
    if not isinstance(payload, dict):
        raise ValueError('Invalid request.')
    row = {}
    for key, limit in limits.items():
        value = payload.get(key, '')
        if not isinstance(value,str) or len(value)>limit or (key!='message' and not value.strip()):
            raise ValueError('Check the '+key+' field.')
        row[key] = value.strip()
    return row


def optional_email(raw):
    if raw is None or raw == '':
        return ''
    if not isinstance(raw, str):
        raise ValueError('Enter a valid email address, or leave it blank.')
    cleaned = raw.strip()
    if not cleaned:
        return ''
    if len(cleaned) > 160 or not re.fullmatch(r'[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+', cleaned):
        raise ValueError('Enter a valid email address, or leave it blank.')
    return cleaned


def source_for(payload, owner):
    if not owner:
        return 'Website'
    source = payload.get('source')
    if source not in SOURCES:
        raise ValueError('Choose where the booking came from.')
    return source


def rental_dates(payload, *, allow_past=False):
    fields_for_dates = fields(payload, dict(start=10,end=10))
    start, end = (date.fromisoformat(fields_for_dates[k]) for k in ('start','end'))
    raw_event = payload.get('event', '')
    if raw_event is None:
        raw_event = ''
    if not isinstance(raw_event, str) or len(raw_event.strip()) > 10:
        raise ValueError('Check the event field.')
    raw_event = raw_event.strip()
    if raw_event:
        event = date.fromisoformat(raw_event)
        if not start <= event <= end:
            raise ValueError('Choose valid rental dates with the event inside the rental period.')
        event_iso = event.isoformat()
    else:
        event_iso = ''
    if start > end or (not allow_past and start < datetime.now(MANILA).date()):
        raise ValueError('Choose valid rental dates with the event inside the rental period.')
    return {'start': start.isoformat(), 'event': event_iso, 'end': end.isoformat()}


def makeup_time(value):
    try:
        when = datetime.strptime(value, '%Y-%m-%dT%H:%M').replace(tzinfo=MANILA)
    except (TypeError, ValueError):
        raise ValueError('Choose a valid date and time in the Philippines.') from None
    if when.strftime('%Y-%m-%dT%H:%M') != value:
        raise ValueError('Choose a valid date and time in the Philippines.')
    return when


def makeup_times(payload):
    times = fields(payload, dict(slot=16, until=16))
    if makeup_time(times['until']) <= makeup_time(times['slot']):
        raise ValueError('Makeup must end after it starts.')
    return times


def check_rental(db, row, exclude=0):
    acc_list = stored_accessories(row.get('accessories'), exclude_item=row['item'])
    wanted = [row['item'], *acc_list]
    overlapping = db.execute(
        'SELECT item,start,end,accessories FROM requests WHERE confirmed=1 AND id!=? AND start<=? AND end>=?',
        (exclude, row['end'], row['start'])
    ).fetchall()
    for other in overlapping:
        taken = {other['item'], *stored_accessories(other['accessories'], exclude_item=other['item'])}
        for piece_id in wanted:
            if piece_id in taken:
                name = CATALOG[piece_id][1] if piece_id in CATALOG else piece_id
                nxt = next_day_iso(other['end'])
                if piece_id == row['item']:
                    raise ValueError(f'{name} is already reserved from {other["start"]} to {other["end"]} (next available {nxt}).')
                raise ValueError(f'{name} is already reserved from {other["start"]} to {other["end"]} (next available {nxt}). Choose other dates or uncheck it.')


def check_makeup(db, row, exclude=0):
    limit = row['until'] or (makeup_time(row['slot']) + timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%M')
    conflicting = db.execute(
        f'SELECT 1 FROM appointments WHERE confirmed=1 AND id!=? AND slot<? AND {MAKEUP_END}>?',
        (exclude,limit,row['slot'])
    ).fetchone()
    if conflicting:
        raise ValueError('That time overlaps a confirmed makeup appointment.')


def rental_meta(payload, *, owner=False, item_id=None, existing=None):
    today_iso = datetime.now(MANILA).date().isoformat()
    if not owner:
        return {
            'booked_on': today_iso,
            'rental_price': catalog_price(item_id),
            'down_payment_status': 'unverified',
            'deposit_status': 'unverified',
            'handed_over': 1,
        }
    if 'booked_on' in payload:
        raw_booked = payload.get('booked_on')
        if raw_booked in (None, ''):
            booked_on = existing['booked_on'] if existing else today_iso
        else:
            if not isinstance(raw_booked, str) or len(raw_booked.strip()) != 10:
                raise ValueError('Choose a valid booking date.')
            try:
                booked_on = date.fromisoformat(raw_booked.strip()).isoformat()
            except ValueError:
                raise ValueError('Choose a valid booking date.') from None
    else:
        booked_on = existing['booked_on'] if existing else today_iso

    if 'rental_price' in payload:
        raw_price = payload.get('rental_price')
        if raw_price in (None, ''):
            rental_price = None
        elif isinstance(raw_price, int) and not isinstance(raw_price, bool) and 1 <= raw_price <= 1000000:
            rental_price = raw_price
        elif isinstance(raw_price, str) and raw_price.strip().isascii() and re.fullmatch(r'[1-9][0-9]{0,5}|1000000', raw_price.strip()):
            rental_price = int(raw_price.strip())
        else:
            raise ValueError('Enter a valid rental price in pesos, or leave it blank.')
    else:
        rental_price = existing['rental_price'] if existing else catalog_price(item_id)

    if 'down_payment_status' in payload:
        down_payment_status = payload.get('down_payment_status')
        if down_payment_status not in DOWN_PAYMENT_STATES:
            raise ValueError('Choose a valid down payment status.')
    else:
        down_payment_status = existing['down_payment_status'] if existing else 'unverified'

    if 'deposit_status' in payload:
        deposit_status = payload.get('deposit_status')
        if deposit_status not in DEPOSIT_STATES:
            raise ValueError('Choose a valid security deposit status.')
    else:
        deposit_status = existing['deposit_status'] if existing else 'unverified'

    if 'handed_over' in payload:
        raw_handed = payload.get('handed_over')
        if raw_handed in (True, 1, '1', 'true', 'on'):
            handed_over = 1
        elif raw_handed in (False, 0, '0', 'false', ''):
            handed_over = 0
        else:
            raise ValueError('Choose whether the items have been handed over.')
    else:
        handed_over = existing['handed_over'] if existing else 1

    return {
        'booked_on': booked_on,
        'rental_price': rental_price,
        'down_payment_status': down_payment_status,
        'deposit_status': deposit_status,
        'handed_over': handed_over,
    }


def save(payload, *, owner=False):
    row = fields(payload, dict(item=40,size=16,name=100,contact=160,message=1000))
    if row['item'] not in CATALOG or row['size'] != CATALOG[row['item']][3]:
        raise ValueError('Choose a listed garment and size.')
    acc_list = parse_accessories(payload.get('accessories'), exclude_item=row['item'])
    row['email'] = optional_email(payload.get('email', ''))
    row.update(rental_dates(payload, allow_past=owner), source=source_for(payload,owner), confirmed=int(owner), accessories=json.dumps(acc_list))
    row.update(rental_meta(payload, owner=owner, item_id=row['item']))
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        check_rental(db,row)
        return db.execute(
            'INSERT INTO requests (item,size,start,end,event,name,contact,email,message,source,confirmed,booked_on,rental_price,down_payment_status,deposit_status,handed_over,accessories) '
            'VALUES (:item,:size,:start,:end,:event,:name,:contact,:email,:message,:source,:confirmed,:booked_on,:rental_price,:down_payment_status,:deposit_status,:handed_over,:accessories)',row
        ).lastrowid


def save_appointment(payload, *, owner=False):
    row = fields(payload, dict(slot=16,name=100,contact=160,message=1000))
    if makeup_time(row['slot']) <= datetime.now(MANILA) and not owner:
        raise ValueError('Choose a future appointment time in the Philippines.')
    guests = payload.get('guests', '1')
    if not isinstance(guests, str) or not guests.isascii() or re.fullmatch(r'[1-9][0-9]?', guests) is None:
        raise ValueError('Enter a group size between 1 and 99.')
    row['email'] = optional_email(payload.get('email', ''))
    row.update(until=None, guests=int(guests), source=source_for(payload,owner), confirmed=int(owner))
    if owner:
        row.update(makeup_times(payload))
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        check_makeup(db,row)
        return db.execute(
            'INSERT INTO appointments (slot,until,guests,name,contact,email,message,source,confirmed) VALUES (:slot,:until,:guests,:name,:contact,:email,:message,:source,:confirmed)',row
        ).lastrowid


def booking(db, table, number):
    row = db.execute(f'SELECT * FROM {table} WHERE id=?',(number,)).fetchone()
    if not row or row['confirmed'] not in (0,1):
        raise ValueError('This booking is missing or closed.')
    return dict(row)


def confirm(number, schedule=None):
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        row = booking(db,'requests',number)
        if schedule is not None:
            row.update(rental_dates(schedule, allow_past=True))
            row.update(rental_meta(schedule, owner=True, item_id=row['item'], existing=row))
            if 'accessories' in schedule:
                row['accessories'] = json.dumps(parse_accessories(schedule.get('accessories'), exclude_item=row['item']))
            if 'message' in schedule:
                msg = schedule.get('message', '')
                if not isinstance(msg, str) or len(msg) > 1000:
                    raise ValueError('Check the message field.')
                row['message'] = msg.strip()
        row['accessories'] = json.dumps(stored_accessories(row.get('accessories'), exclude_item=row['item']))
        check_rental(db,row,number)
        db.execute(
            'UPDATE requests SET confirmed=1,start=:start,end=:end,event=:event,message=:message,'
            'booked_on=:booked_on,rental_price=:rental_price,down_payment_status=:down_payment_status,'
            'deposit_status=:deposit_status,handed_over=:handed_over,accessories=:accessories WHERE id=:id',row
        )


def confirm_appointment(number, schedule=None):
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        row = booking(db,'appointments',number)
        if schedule is not None:
            row.update(makeup_times(schedule))
            if 'message' in schedule:
                msg = schedule.get('message', '')
                if not isinstance(msg, str) or len(msg) > 1000:
                    raise ValueError('Check the message field.')
                row['message'] = msg.strip()
        elif row['until'] is None:
            row['until'] = (makeup_time(row['slot']) + timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M')
        check_makeup(db,row,number)
        db.execute('UPDATE appointments SET confirmed=1,slot=:slot,until=:until,message=:message WHERE id=:id',row)


def update_booking(kind, number, payload):
    table = TABLES[kind]
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        existing = db.execute(f'SELECT * FROM {table} WHERE id=?', (number,)).fetchone()
        if not existing:
            raise ValueError('This booking no longer exists.')
        row = dict(existing)
        if 'name' in payload:
            row['name'] = fields(payload, dict(name=100))['name']
        if 'contact' in payload:
            row['contact'] = fields(payload, dict(contact=160))['contact']
        if 'email' in payload:
            row['email'] = optional_email(payload.get('email', ''))
        else:
            row['email'] = row.get('email') or ''
        if 'message' in payload:
            msg = payload.get('message', '')
            if not isinstance(msg, str) or len(msg) > 1000:
                raise ValueError('Check the message field.')
            row['message'] = msg.strip()
        if 'source' in payload:
            src = payload.get('source')
            if src not in ('Website', *SOURCES):
                raise ValueError('Choose a valid booking source.')
            row['source'] = src

        if kind == 'rental':
            if 'item' in payload:
                item_id = fields(payload, dict(item=40))['item']
                if item_id not in CATALOG:
                    raise ValueError('Choose a listed garment or accessory.')
                row['item'] = item_id
                row['size'] = CATALOG[item_id][3]
            if 'accessories' in payload:
                acc_list = parse_accessories(payload.get('accessories'), exclude_item=row['item'])
            else:
                acc_list = stored_accessories(row.get('accessories'), exclude_item=row['item'])
            row['accessories'] = json.dumps(acc_list)
            if any(k in payload for k in ('start', 'end', 'event')):
                merged_dates = {
                    'start': payload.get('start', row['start']),
                    'end': payload.get('end', row['end']),
                    'event': payload.get('event', row['event'] or ''),
                }
                row.update(rental_dates(merged_dates, allow_past=True))
            row.update(rental_meta(payload, owner=True, item_id=row['item'], existing=row))
            if row['confirmed'] == 1:
                check_rental(db, row, number)
            db.execute(
                'UPDATE requests SET item=:item,size=:size,start=:start,end=:end,event=:event,'
                'name=:name,contact=:contact,email=:email,message=:message,source=:source,'
                'booked_on=:booked_on,rental_price=:rental_price,down_payment_status=:down_payment_status,'
                'deposit_status=:deposit_status,handed_over=:handed_over,accessories=:accessories WHERE id=:id', row
            )
        else:
            if 'guests' in payload:
                raw_guests = str(payload.get('guests', '')).strip()
                if not raw_guests.isascii() or re.fullmatch(r'[1-9][0-9]?', raw_guests) is None:
                    raise ValueError('Enter a group size between 1 and 99.')
                row['guests'] = int(raw_guests)
            if any(k in payload for k in ('slot', 'until')):
                merged_times = {
                    'slot': payload.get('slot', row['slot']),
                    'until': payload.get('until', row['until'] or (makeup_time(row['slot']) + timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M')),
                }
                row.update(makeup_times(merged_times))
            if row['confirmed'] == 1:
                check_makeup(db, row, number)
            db.execute(
                'UPDATE appointments SET slot=:slot,until=:until,guests=:guests,'
                'name=:name,contact=:contact,email=:email,message=:message,source=:source WHERE id=:id', row
            )


def delete_booking(kind, number):
    table = TABLES[kind]
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        cur = db.execute(f'DELETE FROM {table} WHERE id=?', (number,))
        if cur.rowcount == 0:
            raise ValueError('This booking no longer exists.')


def close_booking(kind, number, action):
    table = TABLES[kind]
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        row = booking(db,table,number)
        if action == 'return' and (kind != 'rental' or row['confirmed'] != 1
                                   or row['start'] > datetime.now(MANILA).date().isoformat()):
            raise ValueError('Only a rental that has started can be marked returned.')
        status = 2 if action == 'return' else (-1 if row['confirmed'] else -2)
        db.execute(f'UPDATE {table} SET confirmed=? WHERE id=?',(status,number))
        return status


def availability():
    with closing(connect()) as db:
        out = []
        for row in db.execute('SELECT item,size,start,end,handed_over,accessories FROM requests WHERE confirmed=1'):
            out.append({
                'item': row['item'],
                'size': row['size'],
                'start': row['start'],
                'end': row['end'],
                'handed_over': row['handed_over'],
                'bundled_with': None,
            })
            for acc_id in stored_accessories(row['accessories'], exclude_item=row['item']):
                out.append({
                    'item': acc_id,
                    'size': CATALOG[acc_id][3],
                    'start': row['start'],
                    'end': row['end'],
                    'handed_over': row['handed_over'],
                    'bundled_with': row['item'],
                })
        return out


def booking_ref(kind, number):
    return f"KC-{'R' if kind == 'rental' else 'M'}{number}"


def normalize_contact_token(value):
    return re.sub(r'[^a-z0-9]+', '', (value or '').lower())


def verify_contact_match(stored_contact, provided):
    raw_stored = (stored_contact or '').strip().lower()
    raw_provided = (provided or '').strip().lower()
    b = normalize_contact_token(raw_provided)
    if not raw_stored or len(b) < 4:
        return False
    email_match = re.search(r'([^\s@,;<>]+)@([^\s@,;<>]+\.[^\s@,;<>]+)', raw_stored)
    if email_match:
        full_email = normalize_contact_token(email_match.group(0))
        local_part = normalize_contact_token(email_match.group(1))
        if '@' in raw_provided:
            return bool(full_email) and secrets.compare_digest(b, full_email)
        if not local_part:
            return False
        if secrets.compare_digest(b, local_part):
            return True
        return len(local_part) >= 6 and local_part.endswith(b)
    a = normalize_contact_token(raw_stored)
    if not a:
        return False
    return secrets.compare_digest(a, b) or a.endswith(b)


def lookup_booking_status(ref_raw, verify_raw):
    m = re.fullmatch(r'\s*(?:KC-)?([RM])-?(\d{1,10})\s*', (ref_raw or '').upper())
    if not m:
        raise ValueError('Enter a valid booking reference like KC-R2 or KC-M1.')
    kind = 'rental' if m[1] == 'R' else 'makeup'
    number = int(m[2])
    if number <= 0:
        raise ValueError('Enter a valid booking reference like KC-R2 or KC-M1.')
    table = TABLES[kind]
    with closing(connect()) as db:
        if kind == 'makeup':
            row = db.execute(f'SELECT *, {MAKEUP_END} AS estimated_end FROM appointments WHERE id=?', (number,)).fetchone()
        else:
            row = db.execute('SELECT * FROM requests WHERE id=?', (number,)).fetchone()
    if not row or not (verify_contact_match(row['contact'], verify_raw) or verify_contact_match(row['email'] if 'email' in row.keys() else '', verify_raw)):
        raise ValueError('No matching booking found. Double-check your reference code and the last 4 digits/characters of your contact.')
    row = dict(row)
    code_map = {0: 'pending', 1: 'confirmed', 2: 'returned', -1: 'cancelled', -2: 'declined'}
    status_code = code_map.get(row['confirmed'], 'pending')
    if kind == 'rental':
        label_map = {
            'pending': 'Rental Request Received',
            'confirmed': 'Booking Confirmed',
            'returned': 'Returned',
            'cancelled': 'Booking Cancelled',
            'declined': 'Request Declined',
        }
        acc_ids = stored_accessories(row.get('accessories'), exclude_item=row['item'])
        return {
            'ref': booking_ref('rental', number),
            'kind': 'rental',
            'status_code': status_code,
            'status_label': label_map[status_code],
            'piece': CATALOG[row['item']][1] if row['item'] in CATALOG else row['item'],
            'size': row['size'],
            'accessories': [CATALOG[a][1] for a in acc_ids if a in CATALOG],
            'start': row['start'],
            'end': row['end'],
            'event': row['event'] or '',
            'rental_price': row['rental_price'],
            'down_payment_status': row['down_payment_status'],
            'deposit_status': row['deposit_status'],
            'handed_over': bool(row['handed_over']),
        }
    label_map = {
        'pending': 'Pending Confirmation',
        'confirmed': 'Appointment Confirmed',
        'cancelled': 'Appointment Cancelled',
        'declined': 'Request Declined',
    }
    return {
        'ref': booking_ref('makeup', number),
        'kind': 'makeup',
        'status_code': status_code,
        'status_label': label_map[status_code],
        'guests': row['guests'],
        'slot': row['slot'],
        'until': row['until'] or row['estimated_end'],
    }


def owner_records():
    with closing(connect()) as db:
        rentals = []
        for row in db.execute('SELECT * FROM requests ORDER BY id DESC'):
            item = dict(row)
            item['accessories'] = stored_accessories(item.get('accessories'), exclude_item=item['item'])
            rentals.append(item)
        return {
            'rentals': rentals,
            'makeup': [dict(row) for row in db.execute(
                f'SELECT *, {MAKEUP_END} AS estimated_end FROM appointments ORDER BY id DESC'
            )],
        }


class Site(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        self._cache_set = False
        super().__init__(*args,directory=str(ROOT),**kwargs)
    def end_headers(self):
        if not getattr(self, '_cache_set', False) and urlsplit(getattr(self, 'path', '')).path.startswith('/assets/'):
            self.send_header('Cache-Control', 'public, max-age=3600')
            self._cache_set = True
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'strict-origin-when-cross-origin')
        self.send_header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
        super().end_headers()
    def reply(self,status,data):
        body=json.dumps(data).encode()
        self._cache_set = True
        self.send_response(status); self.send_header('Content-Type','application/json'); self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
    def has_owner_key(self):
        key = self.headers.get('Authorization','').encode()
        return secrets.compare_digest(key, ('Bearer '+OWNER_KEY).encode())

    def do_GET(self):
        parsed = urlsplit(self.path)
        path = parsed.path
        if path=='/availability':
            self.reply(200,availability())
        elif path=='/status':
            qs = parse_qs(parsed.query)
            try:
                info = lookup_booking_status(qs.get('ref', [''])[0], qs.get('verify', [''])[0])
                self.reply(200, info)
            except ValueError as e:
                self.reply(404, {'message': str(e)})
        elif path=='/owner/bookings':
            if not self.has_owner_key():
                msg = 'Incorrect owner passcode. Please try again.' if self.headers.get('Authorization') else 'Sign in with your Studio Desk passcode to continue.'
                return self.reply(401,{'message':msg})
            self.reply(200,owner_records())
        elif path=='/owner':
            self.path = '/owner.html'
            super().do_GET()
        elif path in ('/','/index.html','/style.css','/model.js','/app.js','/catalog.json','/owner.js','/owner.css') or re.fullmatch(r'/assets/[A-Za-z0-9-]+\.(webp|jpg|png|mp4)',path) or re.fullmatch(r'/assets/models/[a-z0-9]+/[0-9a-z_]+\.webp',path):
            if path.endswith('.mp4') and self.headers.get('Range'):
                p=ROOT/path.lstrip('/');match=re.fullmatch(r'bytes=(\d+)-(\d*)',self.headers['Range'])
                if not p.is_file(): return self.send_error(404)
                size=p.stat().st_size
                if not match:return self.send_error(416)
                start=int(match[1]);end=min(int(match[2]) if match[2] else size-1,size-1)
                if start>end:return self.send_error(416)
                self.send_response(206);self.send_header('Content-Type','video/mp4');self.send_header('Accept-Ranges','bytes');self.send_header('Content-Range',f'bytes {start}-{end}/{size}');self.send_header('Content-Length',str(end-start+1));self.end_headers()
                with p.open('rb') as f:
                    f.seek(start);remaining=end-start+1
                    while remaining:
                        chunk=f.read(min(65536,remaining))
                        if not chunk:break
                        self.wfile.write(chunk);remaining-=len(chunk)
            else: super().do_GET()
        else:self.send_error(404)
    def do_HEAD(self):
        if self.path in ('/','/index.html'):super().do_HEAD()
        else:self.send_error(405)
    def do_POST(self):
        owner = self.path=='/owner/bookings'
        if self.path not in ('/request','/appointment') and not owner:return self.send_error(404)
        if self.headers.get('Host')!=f'127.0.0.1:{self.server.server_port}' or self.headers.get('Origin') not in (None,'http://'+self.headers['Host']) or self.headers.get_content_type()!='application/json':
            return self.send_error(403)
        if owner and not self.has_owner_key():
            msg = 'Incorrect owner passcode. Please try again.' if self.headers.get('Authorization') else 'Sign in with your Studio Desk passcode to continue.'
            return self.reply(401,{'message':msg})
        try:
            n=int(self.headers.get('Content-Length',0))
            if not 0<n<=8192:raise ValueError('Invalid request size.')
            payload = json.loads(self.rfile.read(n))
            if owner:
                return self.reply(200, self.update_owner_booking(payload))
            handler=save_appointment if self.path=='/appointment' else save
            number=handler(payload)
        except (ValueError, UnicodeError, OverflowError) as e:
            return self.reply(400,{'message':str(e)})
        if self.path=='/request':
            ref = booking_ref('rental', number)
            return self.reply(201,{
                'id':number,
                'ref':ref,
                'status_label':'Rental Request Received',
                'message':f'Rental Request Received ({ref}). Saved in this preview. Kian will review availability, verify any deposit separately, and confirm your booking.',
            })
        ref = booking_ref('makeup', number)
        self.reply(201,{'id':number,'ref':ref,'message':f'Request {ref} saved in this preview. Confirmation is pending.'})

    def update_owner_booking(self, payload):
        if isinstance(payload, dict) and payload.get('action') == 'test_email':
            return {'message': 'Email alerts run on your live Cloudflare Worker with RESEND_API_KEY. Local preview saves bookings only.'}
        choices = fields(payload, {'kind': 10, 'action': 10})
        kind, action = choices['kind'], choices['action']
        if kind not in TABLES or action not in ('add','confirm','edit','delete','cancel','return'):
            raise ValueError('Invalid booking action.')
        if action == 'add':
            save_booking = save if kind == 'rental' else save_appointment
            number = save_booking(payload, owner=True)
            label = f'Booking Confirmed (#{number}) added.' if kind == 'rental' else f'Booking #{number} added.'
            return {'id':number, 'message':label}
        number = payload.get('id')
        if type(number) is not int or not 0 < number <= 2**63-1:
            raise ValueError('Invalid booking reference.')
        if action == 'confirm':
            confirm_booking = confirm if kind == 'rental' else confirm_appointment
            confirm_booking(number,payload)
            label = f'Booking Confirmed (#{number}).' if kind == 'rental' else f'Booking #{number} confirmed.'
            return {'id':number, 'message':label}
        if action == 'edit':
            update_booking(kind, number, payload)
            return {'id': number, 'message': f'Booking #{number} updated.'}
        if action == 'delete':
            delete_booking(kind, number)
            return {'id': number, 'message': f'Booking #{number} deleted.'}
        status = close_booking(kind,number,action)
        return {'message':{2:'Rental marked returned.', -1:'Booking cancelled.', -2:'Request declined.'}[status]}


class AtelierServer(ThreadingHTTPServer):
    request_queue_size = 64


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--confirm',type=int);parser.add_argument('--list',action='store_true');parser.add_argument('--open',action='store_true');parser.add_argument('--port',type=int,default=4197)
    parser.add_argument('--confirm-makeup',type=int)
    args=parser.parse_args()
    if args.confirm:
        confirm(args.confirm);print('Confirmed request',args.confirm)
    elif args.confirm_makeup:
        confirm_appointment(args.confirm_makeup);print('Confirmed makeup appointment',args.confirm_makeup)
    elif args.list:
        with closing(connect()) as db:
            for r in db.execute('SELECT * FROM requests ORDER BY id DESC'):print('Rental',dict(r))
            for r in db.execute('SELECT * FROM appointments ORDER BY id DESC'):print('Makeup',dict(r))
    else:
        server=AtelierServer(('127.0.0.1',args.port),Site);url=f'http://127.0.0.1:{server.server_port}/'
        print(url,flush=True)
        if args.open:
            def open_preview():
                webbrowser.open(url)
                webbrowser.open(url+'owner#'+OWNER_KEY)
            threading.Timer(.3,open_preview).start()
        server.serve_forever()
