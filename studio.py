from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse, json, os, re, secrets, sqlite3, threading, webbrowser

ROOT = Path(__file__).resolve().parent
CATALOG = {r[0]: r for r in json.loads((ROOT/'catalog.json').read_text(encoding='utf-8-sig'))}
DB = Path(os.environ.get('KCREATION_PREVIEW_DB', Path(os.environ.get('LOCALAPPDATA', Path.home()))/'KCreationPreview'/'requests.sqlite'))
MANILA = timezone(timedelta(hours=8))

OWNER_KEY = secrets.token_urlsafe(32)
SOURCES = ('Messenger', 'Facebook page', 'Text', 'In person', 'Phone', 'Other')
TABLES = {'rental': 'requests', 'makeup': 'appointments'}
# shortcut: older appointments had only a start time, review their one-hour estimates in the owner calendar.
MAKEUP_END = "COALESCE(until, strftime('%Y-%m-%dT%H:%M', slot, '+1 hour'))"


def connect():
    DB.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    with db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY,item TEXT,size TEXT,start TEXT,end TEXT,event TEXT,name TEXT,contact TEXT,message TEXT,confirmed INTEGER DEFAULT 0)')
        db.execute('CREATE TABLE IF NOT EXISTS appointments (id INTEGER PRIMARY KEY,slot TEXT,name TEXT,contact TEXT,message TEXT,confirmed INTEGER DEFAULT 0)')
        for table, additions in (
            ('requests', {'source': "TEXT NOT NULL DEFAULT 'Website'"}),
            ('appointments', {'source': "TEXT NOT NULL DEFAULT 'Website'", 'until': 'TEXT',
                              'guests': 'INTEGER NOT NULL DEFAULT 1'}),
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


def source_for(payload, owner):
    if not owner:
        return 'Website'
    source = payload.get('source')
    if source not in SOURCES:
        raise ValueError('Choose where the booking came from.')
    return source


def rental_dates(payload, *, allow_past=False):
    fields_for_dates = fields(payload, dict(start=10,end=10,event=10))
    start, event, end = (date.fromisoformat(fields_for_dates[k]) for k in ('start','event','end'))
    if not start <= event <= end or (not allow_past and start < datetime.now(MANILA).date()):
        raise ValueError('Choose valid rental dates with the event inside the rental period.')
    return {key: value.isoformat() for key, value in (('start', start), ('event', event), ('end', end))}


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
    conflicting = db.execute(
        'SELECT 1 FROM requests WHERE confirmed=1 AND id!=? AND item=? AND size=? AND start<=? AND end>=?',
        (exclude,row['item'],row['size'],row['end'],row['start'])
    ).fetchone()
    if conflicting:
        raise ValueError('That garment is already reserved for part of those dates.')


def check_makeup(db, row, exclude=0):
    limit = row['until'] or (makeup_time(row['slot']) + timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%M')
    conflicting = db.execute(
        f'SELECT 1 FROM appointments WHERE confirmed=1 AND id!=? AND slot<? AND {MAKEUP_END}>?',
        (exclude,limit,row['slot'])
    ).fetchone()
    if conflicting:
        raise ValueError('That time overlaps a confirmed makeup appointment.')


def save(payload, *, owner=False):
    row = fields(payload, dict(item=40,size=16,name=100,contact=160,message=1000))
    if row['item'] not in CATALOG or row['size'] != CATALOG[row['item']][3]:
        raise ValueError('Choose a listed garment and size.')
    row.update(rental_dates(payload, allow_past=owner), source=source_for(payload,owner), confirmed=int(owner))
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        check_rental(db,row)
        return db.execute(
            'INSERT INTO requests (item,size,start,end,event,name,contact,message,source,confirmed) VALUES (:item,:size,:start,:end,:event,:name,:contact,:message,:source,:confirmed)',row
        ).lastrowid


def save_appointment(payload, *, owner=False):
    row = fields(payload, dict(slot=16,name=100,contact=160,message=1000))
    if makeup_time(row['slot']) <= datetime.now(MANILA) and not owner:
        raise ValueError('Choose a future appointment time in the Philippines.')
    guests = payload.get('guests', '1')
    if not isinstance(guests, str) or not guests.isascii() or re.fullmatch(r'[1-9][0-9]?', guests) is None:
        raise ValueError('Enter a group size between 1 and 99.')
    row.update(until=None, guests=int(guests), source=source_for(payload,owner), confirmed=int(owner))
    if owner:
        row.update(makeup_times(payload))
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        check_makeup(db,row)
        return db.execute(
            'INSERT INTO appointments (slot,until,guests,name,contact,message,source,confirmed) VALUES (:slot,:until,:guests,:name,:contact,:message,:source,:confirmed)',row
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
        check_rental(db,row,number)
        db.execute('UPDATE requests SET confirmed=1,start=:start,end=:end,event=:event WHERE id=:id',row)


def confirm_appointment(number, schedule=None):
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        row = booking(db,'appointments',number)
        if schedule is not None:
            row.update(makeup_times(schedule))
        elif row['until'] is None:
            row['until'] = (makeup_time(row['slot']) + timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M')
        check_makeup(db,row,number)
        db.execute('UPDATE appointments SET confirmed=1,slot=:slot,until=:until WHERE id=:id',row)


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
        return [dict(row) for row in db.execute('SELECT item,size,start,end FROM requests WHERE confirmed=1')]


def owner_records():
    with closing(connect()) as db:
        return {
            'rentals': [dict(row) for row in db.execute('SELECT * FROM requests ORDER BY id DESC')],
            'makeup': [dict(row) for row in db.execute(
                f'SELECT *, {MAKEUP_END} AS estimated_end FROM appointments ORDER BY id DESC'
            )],
        }


class Site(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(ROOT),**kwargs)
    def reply(self,status,data):
        body=json.dumps(data).encode()
        self.send_response(status); self.send_header('Content-Type','application/json'); self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
    def has_owner_key(self):
        key = self.headers.get('Authorization','').encode()
        return secrets.compare_digest(key, ('Bearer '+OWNER_KEY).encode())

    def do_GET(self):
        path=self.path.partition('?')[0]
        if path=='/availability':
            self.reply(200,availability())
        elif path=='/owner/bookings':
            if not self.has_owner_key():
                return self.reply(401,{'message':'Open the Studio desk from Preview.cmd to sign in.'})
            self.reply(200,owner_records())
        elif path=='/owner':
            self.path = '/owner.html'
            super().do_GET()
        elif path in ('/','/index.html','/style.css','/model.js','/app.js','/catalog.json','/owner.js','/owner.css') or re.fullmatch(r'/assets/[A-Za-z0-9-]+\.(webp|jpg|mp4)',path):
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
            return self.reply(401,{'message':'Open the Studio desk from Preview.cmd to sign in.'})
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
        self.reply(201,{'message':f'Request #{number} saved in this preview. Confirmation is pending.'})

    def update_owner_booking(self, payload):
        choices = fields(payload, {'kind': 10, 'action': 10})
        kind, action = choices['kind'], choices['action']
        if kind not in TABLES or action not in ('add','confirm','cancel','return'):
            raise ValueError('Invalid booking action.')
        if action == 'add':
            save_booking = save if kind == 'rental' else save_appointment
            number = save_booking(payload, owner=True)
            return {'message':f'Booking #{number} added.'}
        number = payload.get('id')
        if type(number) is not int or not 0 < number <= 2**63-1:
            raise ValueError('Invalid booking reference.')
        if action == 'confirm':
            confirm_booking = confirm if kind == 'rental' else confirm_appointment
            confirm_booking(number,payload)
            return {'message':f'Booking #{number} confirmed.'}
        status = close_booking(kind,number,action)
        return {'message':{2:'Rental marked returned.', -1:'Booking cancelled.', -2:'Request declined.'}[status]}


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
        server=ThreadingHTTPServer(('127.0.0.1',args.port),Site);url=f'http://127.0.0.1:{server.server_port}/'
        print(url,flush=True)
        if args.open:
            def open_preview():
                webbrowser.open(url)
                webbrowser.open(url+'owner#'+OWNER_KEY)
            threading.Timer(.3,open_preview).start()
        server.serve_forever()
