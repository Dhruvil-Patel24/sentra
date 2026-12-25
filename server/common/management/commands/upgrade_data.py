"""
Brings data from the first version of Sentra into the new form.

    python manage.py upgrade_data          only tells what would change
    python manage.py upgrade_data --yes    makes a copy of the whole database first, then changes it

Running it again does no harm: rows that are already new are left alone.
"""
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from common import challans, db, fines, plates
from userlogin.views import clean_mobile

INDIA = timedelta(hours=5, minutes=30)
OLD_OFFENCES = {'helmet_violation': 'no_helmet', 'seatbelt_violation': 'no_seatbelt'}
OLD_STATES = {'pending': 'unpaid', 'confirmed': 'unpaid', 'overdue': 'unpaid', 'dismissed': 'cancelled'}


def utc(moment):
    """The first version saved the clock on the wall as if it were UTC."""
    return moment - INDIA if moment else db.now()


class Command(BaseCommand):
    help = 'Changes data from the first version into the new form, after making a copy of it.'

    def add_arguments(self, parser):
        parser.add_argument('--yes', action='store_true', help='really change the data')

    def handle(self, *args, yes, **options):
        old = db.database['admin']
        has_owner = {'owner_id': {'$type': 'string'}, 'plate_number': {'$type': 'string'}}
        work = [
            ('people move from "admin" to "users", because they are vehicle owners', old, {}, self.person),
            ('accounts lose their old face and bank fields', db.users, {'$or': [
                {k: {'$exists': True}} for k in ('face_data', 'bank_account_number', 'is_active')]}, self.account),
            ('vehicles are marked as confirmed', db.vehicles, {**has_owner, 'confirmed_at': {'$exists': False}},
             self.vehicle),
            ('vehicles without a number plate are removed', db.vehicles, {'plate_number': {'$exists': False}},
             lambda row: db.vehicles.delete_one({'_id': row['_id']})),
            ('challans get the new fields', db.violations, {'violation_type': {'$exists': True}}, self.challan),
        ]
        counts = [(text, rows.count_documents(query)) for text, rows, query, _ in work]
        accounts = db.database['bank_accounts'].count_documents({})
        for text, number in counts + [('made-up bank accounts are removed', accounts)]:
            self.stdout.write(f'{number:5}  {text}')
        if not accounts and not any(number for _, number in counts):
            self.stdout.write(self.style.SUCCESS('Everything is already in the new form.'))
            return
        if not yes:
            self.stdout.write(f'\nNothing was changed in "{db.database.name}". Add --yes to do it.')
            return

        copy = f'{db.database.name}_copy_{timezone.localtime():%Y%m%d_%H%M%S}'
        for name in db.database.list_collection_names():
            db.database[name].aggregate([{'$match': {}}, {'$out': {'db': copy, 'coll': name}}])
            before, after = db.database[name].count_documents({}), db.client[copy][name].count_documents({})
            if before != after:
                self.stderr.write(f'The copy of {name} is not complete. Nothing was changed.')
                return
        self.stdout.write(f'Copy of the old data: database "{copy}"')

        for _, rows, query, change in work:
            for row in list(rows.find(query)):
                change(row)
        old.drop()
        db.database['bank_accounts'].drop()
        db.ensure_indexes()
        self.stdout.write(self.style.SUCCESS('Done. Officers now sign in with their own account: '
                                             'python manage.py create_officer NAME'))

    # ---------- One row at a time ----------

    @staticmethod
    def fields(row):
        try:
            mobile = clean_mobile(row.get('mobile_number', ''))
        except Exception:
            mobile = None
        return {'name': row.get('name', ''), 'mobile_number': mobile, 'face': None,
                'dl_number': plates.clean(row.get('dl_number')), 'created_at': utc(row.get('created_at'))}

    def person(self, row):
        fields = self.fields(row)
        if db.users.find_one({'mobile_number': fields['mobile_number'], 'user_id': {'$ne': row['user_id']}}):
            fields['mobile_number'] = None  # two people with one number: only the account that signs in keeps it
            self.stdout.write(f"  {row['user_id']}: the mobile number belongs to another account")
        db.users.update_one({'user_id': row['user_id']}, {'$setOnInsert': fields}, upsert=True)

    def account(self, row):
        db.users.update_one({'_id': row['_id']}, {
            '$set': self.fields(row), '$unset': dict.fromkeys(('face_data', 'bank_account_number', 'is_active'), '')})

    @staticmethod
    def vehicle(row):
        db.vehicles.update_one({'_id': row['_id']}, {'$set': {
            'plate_number': plates.clean(row['plate_number']), 'confirmed_at': db.now(),
            'created_at': row.get('created_at') or db.now()}})

    @staticmethod
    def challan(row):
        car = db.vehicles.find_one({'vehicle_id': row.get('vehicle_id')}) or {}
        kind = OLD_OFFENCES.get(row['violation_type'], row['violation_type'])
        seen, status = utc(row.get('created_at')), OLD_STATES.get(row.get('status'), row.get('status') or 'unpaid')
        sure = row.get('confidence')
        db.violations.update_one({'_id': row['_id']}, {
            '$set': {
                'offences': [kind], 'status': status, 'plate_number': plates.clean(car.get('plate_number')),
                'place': row.get('location') or 'Place not known', 'created_at': seen, 'issued_at': seen,
                'due_at': seen + timedelta(days=fines.DAYS_TO_PAY), 'updated_at': db.now(), 'photo': None,
                'confidence': sure / 100 if isinstance(sure, (int, float)) and sure > 1 else sure,
                'log': [{**challans.line('Issued'), 'at': seen}],
            },
            '$unset': dict.fromkeys(('violation_type', 'location', 'evidence_photo', 'vehicle_id'), ''),
        })
