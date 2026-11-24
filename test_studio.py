import unittest, tempfile, sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import timedelta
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
if __name__=='__main__':unittest.main()
