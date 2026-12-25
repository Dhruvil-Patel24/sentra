"""
Fills an empty database with sample data, so that every page has something to show.

    python manage.py seed_demo            the dates are counted from today, so run it again before a demo
    python manage.py seed_demo --fresh    the same, and what was added while trying the apps is deleted too
    python manage.py seed_demo --clear    removes the sample data again

The people are invented and the pictures are drawn, not photographed. Every row is marked with sample: true, and both
apps show "Sample data" as long as it is loaded. It is never mixed with real data: a database that was not filled by
this command is refused, also with --fresh.
"""
import json
import random
from datetime import timedelta
from pathlib import Path

import cv2
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone
from PIL import Image, ImageDraw, ImageFont

from common import db, fines, media, plates
from livedetection import cases

PICTURES = Path(__file__).resolve().parents[2] / 'sample'
PLACE = 'SG Highway, Iscon side'

PEOPLE = {  # name: mobile, licence, vehicles with the days until RC, insurance and PUC end
    'Kiran Parmar': ('9876543210', 'GJ0120190012342', {'GJ01ZZ4821': ('Scooter', 2100, 12, 141),
                                                       'GJ01ZV9044': ('Car', 3400, 207, -9)}),
    'Devang Solanki': ('9876543211', 'GJ2720170045810', {'GJ27ZX1190': ('Motorcycle', 1460, 98, 44)}),
    'Farida Shaikh': ('9876543212', 'GJ1820210007716', {'GJ18ZZ0734': ('Scooter', 4020, -31, 18)}),
    'Naresh Chauhan': ('9876543213', 'GJ2720150023907', {'GJ27ZZ6612': ('Motorcycle', 900, 176, 63)}),
    'Ila Trivedi': ('9876543214', 'GJ0120200031254', {'GJ01ZR2047': ('Scooter', 2800, 301, 120)}),
    'Bhavik Rathod': ('9876543215', 'GJ2720180019663', {'GJ27ZK3905': ('Scooter', 1980, 55, 7)}),
    'Sejal Vaghela': ('9876543216', 'GJ0120160038471', {'GJ01ZT8813': ('Motorcycle', 610, 240, 88)}),
}
CHALLANS = [  # picture, days ago, state, days ago it was settled
    ('k9', 203.1, 'unpaid', None), ('k8', 52.3, 'paid', 49), ('k7', 47.2, 'disputed', 44), ('k6', 44, 'unpaid', None),
    ('k5', 15.1, 'disputed', None), ('k4', 12.25, 'unpaid', None), ('k3', 9, 'disputed', None),
    ('k2', 7.2, 'paid', 5), ('k1', 6.1, 'unpaid', None),
]
DISPUTES = {  # picture: days ago, reason, words, reply
    'k7': (44, 'The number plate is not mine', 'My plate ends in 2041, not 2047.',
           'You are right, the last digit was read wrongly. The challan is cancelled and nothing is due.'),
    'k5': (2.2, 'I sold this vehicle',
           'I sold this motorcycle in October. The transfer papers are already filed at the RTO.', None),
    'k3': (1.1, 'I was wearing a helmet',
           'My helmet is black, so it may look like hair in the photo. Please look at it again.', None),
}
WAITING = [('c3', 66, 10), ('c2', 41, 8), ('c1', 18, 9)]  # picture, minutes ago, frames that agree
BY_HOUR = {7: (62, 7), 8: (118, 14), 9: (141, 19), 10: (96, 11), 11: (74, 8), 12: (70, 7), 13: (81, 9), 14: (88, 10),
           15: (102, 12), 16: (134, 17), 17: (151, 18), 18: (149, 19), 19: (97, 12), 20: (58, 8)}
WORN = [79, 80, 78, 81, 82, 80, 83, 84, 82, 85, 86, 85, 87]  # percent with a helmet, the last 13 days before today


def ago(days=0.0, minutes=0):
    return db.now() - timedelta(days=days, minutes=minutes)


class Command(BaseCommand):
    help = 'Loads sample data into an empty database, or removes it again with --clear.'

    def add_arguments(self, parser):
        parser.add_argument('--clear', action='store_true', help='remove the sample data again')
        parser.add_argument('--fresh', action='store_true', help='also delete what was added while trying the apps')

    def handle(self, *args, clear, fresh, **options):
        own = sum(rows.count_documents({'sample': {'$ne': True}}) for rows in (db.users, db.vehicles, db.violations))
        loaded = bool(db.option('sample_data'))
        if own and not clear:
            if not loaded:
                raise CommandError(f'The database "{db.database.name}" already holds real data, so sample data does '
                                   'not belong there. Set another name in server/.env first, for example '
                                   'MONGO_DB=sentra_demo')
            if not fresh:
                raise CommandError(f'Accounts, vehicles or challans were added to "{db.database.name}" after the sample '
                                   f'data was loaded ({own} in all). To delete them too and start again: '
                                   'python manage.py seed_demo --fresh')
        # When everybody in it is invented, the disputes and payments made while trying the apps are too
        self.clear({} if loaded and (fresh or not own) else {'sample': True})
        if clear:
            self.stdout.write(self.style.SUCCESS('The sample data is removed.'))
            return
        db.ensure_indexes()
        self.boxes = json.loads((PICTURES / 'boxes.json').read_text('utf-8'))
        self.owners = {}
        self.people()
        numbers = {name: self.challan(name, days, state, settled) for name, days, state, settled in CHALLANS}
        for name, dispute in DISPUTES.items():
            self.dispute(numbers[name], self.boxes[name]['plate'], *dispute)
        for name, minutes, agree in WAITING:
            self.case(name, ago(minutes=minutes), agree)
        self.riders()
        db.set_option('sample_data', True)
        self.stdout.write(self.style.SUCCESS('Sample data is loaded.'))
        self.stdout.write('Citizen app: sign in with 98765 43210. In demo mode the code is shown on the screen.\n'
                          'Admin app:   python manage.py create_officer YOUR_ID')

    @staticmethod
    def clear(which):
        files = [(case.get('photo') or {}).get(part) for case in db.violations.find(which)
                 for part in ('frame', 'head', 'plate')]
        files += [row.get('file') for rows in (db.documents, db.appeals) for row in rows.find(which)]
        for file in filter(None, files):
            (settings.MEDIA_ROOT / file).unlink(missing_ok=True)
        for rows in (db.users, db.vehicles, db.documents, db.violations, db.appeals, db.payments, db.notifications,
                     db.tallies):
            rows.delete_many(which)
        db.set_option('sample_data', False)

    # ---------- People, vehicles and papers ----------

    def people(self):
        for n, (name, (mobile, licence, cars)) in enumerate(PEOPLE.items()):
            user_id = f'USR-SAMPLE{n + 1}'
            db.users.insert_one({'user_id': user_id, 'name': name, 'mobile_number': mobile, 'dl_number': licence,
                                 'face': None, 'created_at': ago(300), 'sample': True})
            for plate, (kind, *left) in cars.items():
                self.owners[plate] = user_id
                car = {'vehicle_id': f'VEH-{plate}', 'owner_id': user_id, 'plate_number': plate, 'vehicle_type': kind}
                db.vehicles.insert_one({**car, 'created_at': ago(300), 'confirmed_at': ago(299), 'sample': True})
                for paper, days in zip(('rc', 'insurance', 'puc'), left):
                    db.documents.insert_one({'vehicle_id': car['vehicle_id'], 'kind': paper, 'state': 'checked',
                                             'expires_at': ago(-days), 'file': None, 'sample': True})
        # Two papers that wait for an officer: a new vehicle, and a new insurance
        db.vehicles.insert_one({'vehicle_id': 'VEH-GJ01ZW5508', 'owner_id': self.owners['GJ27ZX1190'],
                                'plate_number': 'GJ01ZW5508', 'vehicle_type': 'Scooter', 'created_at': ago(1),
                                'confirmed_at': None, 'sample': True})
        db.documents.insert_one({'vehicle_id': 'VEH-GJ01ZW5508', 'kind': 'rc', 'state': 'sent', 'sent_at': ago(1),
                                 'expires_at': ago(-3800), 'file': self.paper('RC', 'GJ01ZW5508', 3800),
                                 'sample': True})
        db.documents.update_one({'vehicle_id': 'VEH-GJ18ZZ0734', 'kind': 'insurance'}, {'$set': {
            'state': 'sent', 'sent_at': ago(0.2), 'expires_at': ago(-334),
            'file': self.paper('Insurance', 'GJ18ZZ0734', 334)}})

    @staticmethod
    def paper(kind, plate, days):
        """A sheet that nobody can mistake for a real paper."""
        sheet = Image.new('RGB', (900, 620), '#FBFBF8')
        draw = ImageDraw.Draw(sheet)
        draw.rectangle((20, 20, 880, 600), outline='#50585D', width=3)
        for y, size, words in ((60, 44, f'{kind} (sample, not a real document)'), (190, 70, plates.pretty(plate)),
                               (330, 34, f'Valid until {timezone.localtime(ago(-days)):%d %B %Y}'),
                               (390, 34, 'Made by: python manage.py seed_demo')):
            draw.text((60, y), words, fill='#15181A', font=ImageFont.load_default(size))
        return media.save_image(sheet, 'papers')

    # ---------- Cases and challans ----------

    def case(self, name, seen, agree=9, **more):
        row, picture = self.boxes[name], cv2.imread(str(PICTURES / f'{name}.jpg'))
        rider = {'box': row['box'], 'conf': row['conf'], 'heads': row['heads'],
                 'plate': {'box': row['plate_box'], 'conf': 0.9}}
        offences = ['no_helmet'] + ['triple_riding'] * (len(row['heads']) >= 3)
        readable = row['plate_conf'] > 0.6
        number = cases.open_case(picture, rider, offences, max(h['conf'] for h in row['heads']), PLACE, None,
                                 row['plate'] if readable else '', row['plate_conf'], agree)
        db.violations.update_one({'violation_id': number}, {'$set': {
            'sample': True, 'created_at': seen, 'updated_at': seen,
            'log': [{'at': seen, 'text': 'Seen by the camera'}], **more}})
        return number

    def challan(self, name, days, state, settled):
        seen, issued, plate = ago(days), ago(days, -24), self.boxes[name]['plate']
        offences = ['no_helmet'] + ['triple_riding'] * (len(self.boxes[name]['heads']) >= 3)
        log = [{'at': seen, 'text': 'Seen by the camera'}, {'at': issued, 'text': 'Approved by officer and issued'}]
        more = {'status': state, 'issued_at': issued, 'due_at': issued + timedelta(days=fines.DAYS_TO_PAY),
                'fine_amount': fines.fine_for(offences), 'decided_by': 'sample'}
        if state == 'paid':
            more |= {'paid_at': ago(settled), 'paid_how': 'UPI'}
            log.append({'at': ago(settled), 'text': 'Paid by UPI'})
        number = self.case(name, seen, log=log, **more)
        if state == 'paid':
            db.payments.insert_one({'payment_id': f"PAY-{db.next_number('payment', 1001)}", 'method': 'UPI',
                                    'user_id': self.owners[plate], 'violation_id': number, 'late': 0,
                                    'fine': more['fine_amount'], 'total': more['fine_amount'], 'demo': True,
                                    'created_at': ago(settled), 'sample': True})
        if name == 'k1':
            db.notifications.insert_one({'user_id': self.owners[plate], 'text': f'New challan {number}: no helmet.',
                                         'about': {'violation_id': number}, 'created_at': issued, 'read_at': None,
                                         'sample': True})
        return number

    def dispute(self, number, plate, days, reason, words, reply):
        sent, lines = ago(days), [{'at': ago(days), 'text': 'Disputed by the owner'}]
        row = {'appeal_id': f"D-{db.next_number('dispute', 101)}", 'violation_id': number, 'reason': reason,
               'user_id': self.owners[plate], 'text': words, 'file': None, 'status': 'waiting', 'created_at': sent,
               'sample': True}
        if reply:
            row |= {'status': 'accepted', 'reply': reply, 'decided_at': sent + timedelta(days=1), 'decided_by': 'sample'}
            lines.append({'at': row['decided_at'], 'text': 'Dispute accepted, challan cancelled'})
            db.violations.update_one({'violation_id': number}, {'$set': {'status': 'cancelled'}})
        db.appeals.insert_one(row)
        db.violations.update_one({'violation_id': number}, {'$push': {'log': {'$each': lines}}})

    # ---------- Numbers for the charts ----------

    @staticmethod
    def riders():
        now, dice = timezone.localtime(), random.Random(4)
        rows = [(f'{now:%Y-%m-%d}T{hour:02}', *BY_HOUR[hour]) for hour in BY_HOUR if hour <= now.hour]
        for back, worn in enumerate(reversed(WORN), 1):
            riders = dice.randint(840, 1120)
            rows.append((f'{now - timedelta(days=back):%Y-%m-%d}T12', riders, round(riders * (100 - worn) / 100)))
        db.tallies.delete_many({'_id': {'$in': [r[0] for r in rows]}})
        db.tallies.insert_many([{'_id': key, 'riders': riders, 'bare': bare, 'sample': True}
                                for key, riders, bare in rows])
