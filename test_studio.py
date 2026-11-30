import unittest, tempfile, sqlite3, json, threading, urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import timedelta
from http.server import ThreadingHTTPServer
from pathlib import Path
import studio

class CalendarTest(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.addCleanup(setattr,studio,'DB',studio.DB)
        studio.DB = Path(self.work.name)/'preview.sqlite'
        self.day = studio.datetime.now(studio.MANILA).date()
    def request(self,start=0,end=2,**fields):
        day=lambda n:(self.day+timedelta(days=n)).isoformat()
        return studio.save(dict(dict(item='classic1',size='M',start=day(start),event=day(start),end=day(end),name='Demo',contact='demo@example.invalid',message=''),**fields))
    def test_pending_confirmation_and_return(self):
        first=self.request(); competing=self.request()
        studio.confirm(first);studio.confirm(first)
        with self.assertRaises(ValueError):studio.confirm(competing)
        with self.assertRaises(ValueError):self.request(start=2)
        studio.confirm(self.request(start=3,end=4))
        studio.confirm(self.request(item='classic2',size='L'))
    def test_makeup_requests(self):
        payload=dict(slot=(self.day+timedelta(days=1)).isoformat()+'T10:00',name='Test',contact='test@example.invalid',message='')
        first=studio.save_appointment(payload)
        second=studio.save_appointment(payload)
        studio.confirm_appointment(first)
        with self.assertRaises(ValueError):studio.confirm_appointment(second)
        with self.assertRaises(ValueError):studio.save_appointment(payload)
        with self.assertRaises(ValueError):studio.save_appointment(dict(payload,slot='2000-01-01T08:00'))
        with self.assertRaises(ValueError):studio.save_appointment(dict(payload,contact=' '))
    def test_invalid_requests(self):
        for args in [dict(start=-1),dict(start=2,end=1),dict(size='XL'),dict(contact=' '),dict(event='2000-01-01')]:
            with self.subTest(args=args),self.assertRaises(ValueError):self.request(**args)

    def test_owner_rental_and_return(self):
        pending = self.request()
        row = studio.owner_records()['rentals'][0]
        self.assertEqual(row['confirmed'], 0)
        direct = studio.save(dict(row, source='Messenger'), owner=True)
        self.assertEqual(studio.availability()[0]['item'], 'classic1')
        with self.assertRaises(ValueError):
            studio.confirm(pending)
        studio.close_booking('rental', direct, 'return')
        self.assertEqual(studio.availability(), [])
        studio.confirm(pending)

    def test_makeup_group_and_time_overlap(self):
        day = (self.day+timedelta(days=1)).isoformat()
        payload = dict(slot=day+'T09:00', until=day+'T12:00', guests='3',
                       name='Group', contact='test@example.invalid', source='Text')
        request = studio.save_appointment(dict(payload, slot=day+'T11:30'))
        direct = studio.save_appointment(payload, owner=True)
        with self.assertRaises(ValueError):
            studio.confirm_appointment(request, {'slot':day+'T11:30', 'until':day+'T12:30'})
        studio.confirm_appointment(request, {'slot':day+'T12:00', 'until':day+'T13:00'})
        rows = studio.owner_records()['makeup']
        self.assertEqual(next(row['guests'] for row in rows if row['id']==direct), 3)

    def test_concurrent_rental_confirmations(self):
        first, second = self.request(), self.request()
        def accept(number):
            try:
                studio.confirm(number)
                return True
            except ValueError:
                return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(accept, (first, second))), [False, True])
        self.assertEqual(len(studio.availability()), 1)

    def test_old_appointments_are_preserved(self):
        day = (self.day+timedelta(days=1)).isoformat()
        with closing(sqlite3.connect(studio.DB)) as db, db:
            db.execute('CREATE TABLE appointments (id INTEGER PRIMARY KEY, slot TEXT, name TEXT, contact TEXT, message TEXT, confirmed INTEGER)')
            db.execute('INSERT INTO appointments VALUES (1, ?, ?, ?, ?, 1)',
                       (day+'T09:00', 'Legacy demo', 'demo@example.invalid', ''))
        row = studio.owner_records()['makeup'][0]
        self.assertEqual(row['name'], 'Legacy demo')
        self.assertEqual(row['estimated_end'], day+'T10:00')
        self.assertEqual(row['guests'], 1)

    def test_optional_event_date(self):
        req_id = self.request(event='')
        row = studio.owner_records()['rentals'][0]
        self.assertEqual(row['id'], req_id)
        self.assertEqual(row['event'], '')
        studio.confirm(req_id, dict(start=row['start'], end=row['end'], event=''))
        self.assertEqual(studio.owner_records()['rentals'][0]['confirmed'], 1)
        with self.assertRaises(ValueError):
            self.request(event='not-a-date')

    def test_old_rentals_are_preserved(self):
        day = self.day.isoformat()
        end = (self.day+timedelta(days=2)).isoformat()
        with closing(sqlite3.connect(studio.DB)) as db, db:
            db.execute('CREATE TABLE requests (id INTEGER PRIMARY KEY,item TEXT,size TEXT,start TEXT,end TEXT,event TEXT,name TEXT,contact TEXT,message TEXT,confirmed INTEGER DEFAULT 0)')
            db.execute('INSERT INTO requests VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
                       ('classic1', 'M', day, end, day, 'Legacy rental', 'demo@example.invalid', 'Existing note'))
        row = studio.owner_records()['rentals'][0]
        self.assertEqual(row['name'], 'Legacy rental')
        self.assertEqual(row['message'], 'Existing note')
        self.assertEqual(row['down_payment_status'], 'unverified')
        self.assertEqual(row['deposit_status'], 'unverified')
        self.assertEqual(row['handed_over'], 1)
        self.assertIsNone(row['rental_price'])

    def test_customer_request_never_auto_confirms_payment(self):
        req_id = self.request(down_payment_status='received', deposit_status='received', rental_price=2500, handed_over=1)
        row = studio.owner_records()['rentals'][0]
        self.assertEqual(row['id'], req_id)
        self.assertEqual(row['confirmed'], 0)
        self.assertEqual(row['down_payment_status'], 'unverified')
        self.assertEqual(row['deposit_status'], 'unverified')
        self.assertIsNone(row['rental_price'])

    def test_owner_payment_verification_and_handover(self):
        day = lambda n: (self.day+timedelta(days=n)).isoformat()
        booking_id = studio.save(dict(
            item='modern6', size='M', start=day(0), event=day(1), end=day(4),
            booked_on='2026-11-16', rental_price='2500',
            down_payment_status='received', deposit_status='unverified', handed_over=0,
            name='Sample Client', contact='sample@example.invalid',
            message='Corset M, pants 32', source='Messenger'
        ), owner=True)
        row = studio.owner_records()['rentals'][0]
        self.assertEqual(row['id'], booking_id)
        self.assertEqual(row['booked_on'], '2026-11-16')
        self.assertEqual(row['rental_price'], 2500)
        self.assertEqual(row['down_payment_status'], 'received')
        self.assertEqual(row['deposit_status'], 'unverified')
        self.assertEqual(row['handed_over'], 0)
        avail = studio.availability()
        self.assertEqual(len(avail), 1)
        self.assertEqual(avail[0]['handed_over'], 0)
        studio.confirm(booking_id, dict(
            start=day(0), event=day(1), end=day(4),
            deposit_status='received', handed_over=1, rental_price=''
        ))
        updated = studio.owner_records()['rentals'][0]
        self.assertEqual(updated['deposit_status'], 'received')
        self.assertEqual(updated['handed_over'], 1)
        self.assertIsNone(updated['rental_price'])
        self.assertEqual(studio.availability()[0]['handed_over'], 1)

    def test_http_rental_labels_and_qr_asset(self):
        class QuietSite(studio.Site):
            def log_message(self, *args): pass
        server = ThreadingHTTPServer(('127.0.0.1', 0), QuietSite)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = f'http://127.0.0.1:{server.server_port}'

        with urllib.request.urlopen(base + '/assets/gcash-deposit-qr.png') as res:
            self.assertEqual(res.status, 200)
            self.assertEqual(res.headers.get_content_type(), 'image/png')
            self.assertEqual(res.headers.get('X-Content-Type-Options'), 'nosniff')
            self.assertEqual(res.headers.get('X-Frame-Options'), 'DENY')
            self.assertGreater(len(res.read()), 1000)

        with urllib.request.urlopen(base + '/assets/models/classic1/01_front.webp') as res:
            self.assertEqual(res.status, 200)
            self.assertIn('max-age=', res.headers.get('Cache-Control', ''))
            self.assertGreater(len(res.read()), 1000)

        for angle in ('01_front.webp', '03_back.webp'):
            with urllib.request.urlopen(base + f'/assets/models/acc1/{angle}') as res:
                self.assertEqual(res.status, 200)
                self.assertIn('max-age=', res.headers.get('Cache-Control', ''))
                self.assertGreater(len(res.read()), 1000)

        day = lambda n: (self.day+timedelta(days=n)).isoformat()
        req = urllib.request.Request(
            base + '/request',
            data=json.dumps(dict(item='classic1', size='M', start=day(1), event=day(1), end=day(4),
                                 name='Sample', contact='sample@example.invalid', message='')).encode(),
            headers={'Content-Type': 'application/json', 'Origin': base},
            method='POST',
        )
        with urllib.request.urlopen(req) as res:
            self.assertEqual(res.status, 201)
            body = json.loads(res.read())
            self.assertEqual(body['status_label'], 'Rental Request Received')
            self.assertIn('Rental Request Received', body['message'])
            booking_id = body['id']

        confirm_req = urllib.request.Request(
            base + '/owner/bookings',
            data=json.dumps(dict(kind='rental', action='confirm', id=booking_id,
                                 start=day(1), event=day(1), end=day(4),
                                 down_payment_status='received', deposit_status='received', handed_over=0)).encode(),
            headers={'Content-Type': 'application/json', 'Origin': base, 'Authorization': 'Bearer ' + studio.OWNER_KEY},
            method='POST',
        )
        with urllib.request.urlopen(confirm_req) as res:
            self.assertEqual(res.status, 200)
            body = json.loads(res.read())
            self.assertIn('Booking Confirmed', body['message'])

    def test_accessories_catalog_assets_and_booking(self):
        acc_ids = [f'acc{i}' for i in range(1, 9)]
        for acc_id in acc_ids:
            self.assertIn(acc_id, studio.CATALOG)
            self.assertEqual(studio.CATALOG[acc_id][2], 'Accessories')
            self.assertEqual(studio.CATALOG[acc_id][3], 'One size')
            for suffix in ('.webp', '-form.webp', '-reverse.webp'):
                self.assertTrue((studio.ROOT / 'assets' / f'{acc_id}{suffix}').is_file(),
                                f'Missing original accessory asset: {acc_id}{suffix}')
            for angle_file in ('01_front.webp', '03_back.webp'):
                self.assertTrue((studio.ROOT / 'assets' / 'models' / acc_id / angle_file).is_file(),
                                f'Missing accessory gallery angle: models/{acc_id}/{angle_file}')
            for unused_angle in ('02_left34.webp', '04_right34.webp'):
                self.assertFalse((studio.ROOT / 'assets' / 'models' / acc_id / unused_angle).exists(),
                                 f'Accessory 3/4 frame should not exist: models/{acc_id}/{unused_angle}')
        for item_id, row in studio.CATALOG.items():
            if row[2] == 'Accessories':
                continue
            self.assertTrue((studio.ROOT / 'assets' / f'{item_id}.webp').is_file(),
                            f'Missing original outfit photo: {item_id}.webp')
            if len(row) > 5 and row[5]:
                self.assertTrue((studio.ROOT / 'assets' / f'{row[5]}.webp').is_file(),
                                f'Missing original back photo: {row[5]}.webp')
            for angle_file in ('01_front.webp', '02_left34.webp', '03_back.webp', '04_right34.webp'):
                self.assertTrue((studio.ROOT / 'assets' / 'models' / item_id / angle_file).is_file(),
                                f'Missing models/{item_id}/{angle_file}')
            for suffix in ('-form.webp', '-reverse.webp'):
                self.assertFalse((studio.ROOT / 'assets' / f'{item_id}{suffix}').exists(),
                                 f'Legacy outfit cutout still present: {item_id}{suffix}')
        booking_id = self.request(item='acc5', size='One size', event='')
        studio.confirm(booking_id)
        self.assertEqual(studio.availability()[0]['item'], 'acc5')
        studio.close_booking('rental', booking_id, 'return')
        self.assertEqual(studio.availability(), [])

    def test_edit_and_delete_history_and_new_sources(self):
        day = lambda n: (self.day+timedelta(days=n)).isoformat()
        rid = studio.save(dict(
            item='classic1', size='M', start=day(0), end=day(2), event=day(1),
            name='Ana Cruz', contact='ana@example.invalid', message='Initial note',
            source='Gmail / Email', down_payment_status='received', deposit_status='received', handed_over=1
        ), owner=True)
        studio.close_booking('rental', rid, 'return')
        # Edit a returned history record (name, piece, deposit status, source, notes)
        studio.update_booking('rental', rid, dict(
            name='Ana Maria Cruz', item='modern7', rental_price='2800',
            deposit_status='returned', source='Instagram', message='Updated after return'
        ))
        row = studio.owner_records()['rentals'][0]
        self.assertEqual(row['name'], 'Ana Maria Cruz')
        self.assertEqual(row['item'], 'modern7')
        self.assertEqual(row['size'], 'L')
        self.assertEqual(row['rental_price'], 2800)
        self.assertEqual(row['deposit_status'], 'returned')
        self.assertEqual(row['source'], 'Instagram')
        self.assertEqual(row['confirmed'], 2)
        # Permanently delete the history record
        studio.delete_booking('rental', rid)
        self.assertEqual(studio.owner_records()['rentals'], [])
        with self.assertRaises(ValueError):
            studio.delete_booking('rental', rid)

        # Makeup edit (guests, notes, source) and delete
        mid = studio.save_appointment(dict(
            slot=day(1)+'T09:00', until=day(1)+'T11:00', guests='2',
            name='Bea', contact='09170000000', message='Soft glam', source='TikTok'
        ), owner=True)
        studio.update_booking('makeup', mid, dict(guests='4', message='Updated to bridal entourage'))
        mrow = studio.owner_records()['makeup'][0]
        self.assertEqual(mrow['guests'], 4)
        self.assertEqual(mrow['message'], 'Updated to bridal entourage')
        studio.delete_booking('makeup', mid)
        self.assertEqual(studio.owner_records()['makeup'], [])

    def test_paired_accessories_availability_and_isolated_dates(self):
        day = lambda n: (self.day+timedelta(days=n)).isoformat()
        # Customer requests an outfit with 2 matched accessories
        req_id = self.request(item='modern7', size='L', start=0, end=2, event=day(1), accessories=['acc1', 'acc3'])
        row = studio.owner_records()['rentals'][0]
        self.assertEqual(row['accessories'], ['acc1', 'acc3'])
        # Kian adjusts compatible accessories before confirming (adds acc5, keeps acc1 & acc3)
        studio.confirm(req_id, dict(start=day(0), end=day(2), event=day(1), accessories=['acc1', 'acc3', 'acc5'], handed_over=1))
        avail = studio.availability()
        by_item = {a['item']: a for a in avail}
        self.assertEqual(set(by_item.keys()), {'modern7', 'acc1', 'acc3', 'acc5'})
        self.assertIsNone(by_item['modern7']['bundled_with'])
        self.assertEqual(by_item['acc3']['bundled_with'], 'modern7')
        # Overlapping isolated rental of paired accessory is blocked with clear piece name & next available date
        with self.assertRaises(ValueError) as ctx:
            self.request(item='acc3', size='One size', start=1, end=3, event='')
        self.assertIn('Articulated finger armor', str(ctx.exception))
        self.assertIn(day(3), str(ctx.exception))
        # Overlapping outfit trying to pair the same accessory is also blocked
        with self.assertRaises(ValueError) as ctx2:
            self.request(item='classic1', size='M', start=0, end=2, event='', accessories=['acc1'])
        self.assertIn('Gilded laurel headpiece', str(ctx2.exception))
        # Isolated rental of acc3 on non-overlapping future available dates SUCCEEDS
        iso_id = self.request(item='acc3', size='One size', start=3, end=5, event='')
        studio.confirm(iso_id, dict(start=day(3), end=day(5), event='', handed_over=0))
        # Reject non-accessory ID in accessories array
        with self.assertRaises(ValueError):
            self.request(item='classic2', size='L', start=6, end=7, event='', accessories=['modern7'])
        # Returning the outfit releases the outfit and all paired accessories (while keeping future isolated acc3)
        studio.close_booking('rental', req_id, 'return')
        remaining = studio.availability()
        self.assertEqual(len(remaining), 1)
        self.assertEqual(remaining[0]['item'], 'acc3')
        self.assertIsNone(remaining[0]['bundled_with'])

    def test_private_booking_status_lookup(self):
        day = lambda n: (self.day+timedelta(days=n)).isoformat()
        rid = self.request(item='modern7', size='L', start=0, end=2, event=day(1),
                           contact='0917-555-8294', message='Private fitting note', accessories=['acc1'])
        # Wrong contact or too short (<4 chars) must fail (no snooping)
        with self.assertRaises(ValueError):
            studio.lookup_booking_status(f'KC-R{rid}', '9999')
        with self.assertRaises(ValueError):
            studio.lookup_booking_status(f'KC-R{rid}', '294')
        # Valid last 4 digits returns pending summary without leaking raw contact/notes
        pending = studio.lookup_booking_status(f'KC-R{rid}', '8294')
        self.assertEqual(pending['ref'], f'KC-R{rid}')
        self.assertEqual(pending['status_code'], 'pending')
        self.assertEqual(pending['status_label'], 'Rental Request Received')
        self.assertEqual(pending['accessories'], ['Gilded laurel headpiece'])
        self.assertNotIn('contact', pending)
        self.assertNotIn('message', pending)
        # Confirming updates live status
        studio.confirm(rid, dict(start=day(0), end=day(2), event=day(1), down_payment_status='received', deposit_status='received'))
        confirmed = studio.lookup_booking_status(f'kc-r{rid}', '0917 555 8294')
        self.assertEqual(confirmed['status_code'], 'confirmed')
        self.assertEqual(confirmed['status_label'], 'Booking Confirmed')
        self.assertEqual(confirmed['down_payment_status'], 'received')
        # Makeup status & decline flow (domain suffix must never pass email verification)
        mid = studio.save_appointment(dict(slot=day(2)+'T09:00', name='Mina', contact='mina@example.com', message='Soft glam', guests='2'))
        studio.close_booking('makeup', mid, 'cancel')
        for bad_verify in ('example.com', 'lcom', '@example.com', 'a@example.com'):
            with self.assertRaises(ValueError):
                studio.lookup_booking_status(f'KC-M{mid}', bad_verify)
        declined = studio.lookup_booking_status(f'KC-M{mid}', 'mina')
        self.assertEqual(declined['status_code'], 'declined')
        self.assertEqual(declined['status_label'], 'Request Declined')
        self.assertEqual(studio.lookup_booking_status(f'KC-M{mid}', 'mina@example.com')['ref'], f'KC-M{mid}')

    def test_optional_email_and_status_lookup(self):
        day = lambda n: (self.day+timedelta(days=n)).isoformat()
        with self.assertRaises(ValueError):
            studio.save(dict(item='classic1', size='M', start=day(0), end=day(2), event='',
                             name='Ana', contact='09171234567', email='not-an-email', message=''))
        rid = studio.save(dict(item='classic1', size='M', start=day(0), end=day(2), event='',
                          name='Ana', contact='09171234567', email='ana.garcia@gmail.com', message=''))
        mid = studio.save_appointment(dict(slot=day(2)+'T10:00', name='Ana', contact='09171234567',
                                      email='ana.garcia@gmail.com', message='', guests='1'))
        data = studio.owner_records()
        r_row = next(r for r in data['rentals'] if r['id'] == rid)
        m_row = next(m for m in data['makeup'] if m['id'] == mid)
        self.assertEqual(r_row['email'], 'ana.garcia@gmail.com')
        self.assertEqual(m_row['email'], 'ana.garcia@gmail.com')
        # Domain suffix guesses must fail; full email or phone/local-part match succeeds
        for bad_verify in ('gmail.com', 'lcom', '@gmail.com', 'other@gmail.com'):
            with self.assertRaises(ValueError):
                studio.lookup_booking_status(f'KC-R{rid}', bad_verify)
        self.assertEqual(studio.lookup_booking_status(f'KC-R{rid}', 'ana.garcia@gmail.com')['ref'], f'KC-R{rid}')
        self.assertEqual(studio.lookup_booking_status(f'KC-R{rid}', 'ana.garcia')['ref'], f'KC-R{rid}')
        studio.update_booking('rental', rid, dict(email='new.ana@gmail.com'))
        by_new = studio.lookup_booking_status(f'KC-R{rid}', 'new.ana@gmail.com')
        self.assertEqual(by_new['ref'], f'KC-R{rid}')
if __name__=='__main__':unittest.main()
