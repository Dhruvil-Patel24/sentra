import io
from datetime import datetime

from django.contrib.auth.hashers import check_password
from django.core.management import CommandError, call_command

from common import db

from .base import ApiTest


def run(name, *args, **options):
    out = io.StringIO()
    call_command(name, *args, stdout=out, stderr=out, **options)
    return out.getvalue()


class Officers(ApiTest):
    def test_creating_an_officer_and_a_new_password(self):
        run('create_officer', 'Ravi', password='first-password')
        run('create_officer', 'ravi', password='second-password')
        self.assertTrue(check_password('second-password', db.officers.find_one({'username': 'ravi'})['password']))
        with self.assertRaises(CommandError):
            run('create_officer', 'ravi', password='short')


class SampleData(ApiTest):
    def test_it_never_mixes_with_real_data(self):
        for options in ({}, {'fresh': True}):
            with self.assertRaisesMessage(CommandError, 'already holds real data'):
                run('seed_demo', **options)
        self.assertGreater(db.users.count_documents({}), 0)

    def test_what_was_added_while_trying_the_apps_is_only_deleted_on_request(self):
        db.users.delete_many({})
        db.vehicles.delete_many({})
        run('seed_demo')
        db.vehicles.insert_one({'vehicle_id': 'VEH-NEW', 'plate_number': 'GJ05CD5678', 'owner_id': 'USR-SAMPLE1'})
        with self.assertRaisesMessage(CommandError, '--fresh'):
            run('seed_demo')
        self.assertEqual(db.vehicles.count_documents({'vehicle_id': 'VEH-NEW'}), 1)
        run('seed_demo', fresh=True)
        self.assertEqual(db.vehicles.count_documents({'vehicle_id': 'VEH-NEW'}), 0)
        self.assertEqual(self.call('penalty/data/', token=self.officer)['counts']['all'], 9)

    def test_every_page_has_something_to_show_and_clearing_leaves_nothing(self):
        db.users.delete_many({})
        db.vehicles.delete_many({})
        run('seed_demo')
        run('seed_demo')  # again, for fresh dates
        self.assertTrue(self.call('health/')['sample_data'])
        stats = self.call('dashboard/stats/', token=self.officer)
        self.assertEqual((stats['waiting']['cases'], stats['waiting']['disputes'], stats['waiting']['papers']), (3, 2, 2))
        self.assertEqual(self.call('penalty/data/', token=self.officer)['counts'],
                         {'all': 9, 'unpaid': 2, 'overdue': 2, 'paid': 2, 'disputed': 2, 'cancelled': 1})
        case = self.call('livedetection/violations/', token=self.officer)['cases'][0]
        self.assertEqual(self.status(case['photo']['frame']), 200)
        self.assertEqual(len(self.call('dashboard/violation-trends/', token=self.officer)['days']), 14)
        run('seed_demo', clear=True)
        for rows in (db.users, db.vehicles, db.documents, db.violations, db.appeals, db.payments, db.notifications,
                     db.tallies):
            self.assertEqual(rows.count_documents({}), 0, rows.name)


class OldData(ApiTest):
    def setUp(self):
        super().setUp()
        for rows in (db.users, db.vehicles):
            rows.delete_many({})
        then = datetime(2025, 9, 1, 10, 0)
        db.database['admin'].insert_one({
            'user_id': 'USR000001', 'name': 'Old Owner', 'mobile_number': '+91-9876500001', 'dl_number': 'GJ01 2019',
            'email': 'x@example.com', 'bank_account_number': '1', 'face_data': None, 'is_active': True,
            'created_at': then})
        db.users.insert_one({'user_id': 'USR000002', 'name': 'New', 'mobile_number': '9876500002', 'dl_number': 'GJ02',
                             'bank_account_number': '2', 'face_data': {'a': 1}, 'is_active': True, 'created_at': then})
        db.vehicles.insert_one({'vehicle_id': 'VEH000001', 'owner_id': 'USR000001', 'plate_number': 'GJ 01 AB 1234',
                                'vehicle_type': 'Car'})
        db.vehicles.insert_one({'vehicle_id': 'VEH000002', 'user_id': 'USR000002', 'created_at': then})
        db.violations.insert_one({'violation_id': 'VIO000001', 'vehicle_id': 'VEH000001', 'status': 'pending',
                                  'violation_type': 'speeding', 'fine_amount': 1000, 'location': 'CG Road',
                                  'evidence_photo': '/static/evidence/1.jpg', 'confidence': 92, 'created_at': then})
        db.database['bank_accounts'].insert_one({'user_id': 'USR000002', 'balance': 5000.0})
        self.addCleanup(self.drop_copies)

    @staticmethod
    def drop_copies():
        for name in db.client.list_database_names():
            if name.startswith(f'{db.database.name}_copy_'):
                db.client.drop_database(name)

    def test_without_yes_nothing_changes(self):
        self.assertIn('Nothing was changed', run('upgrade_data'))
        self.assertIn('violation_type', db.violations.find_one())

    def test_the_old_data_works_in_the_new_apps_and_a_copy_is_kept(self):
        run('upgrade_data', yes=True)
        copies = [n for n in db.client.list_database_names() if n.startswith(f'{db.database.name}_copy_')]
        self.assertEqual(db.client[copies[0]]['bank_accounts'].count_documents({}), 1)
        self.assertNotIn('bank_accounts', db.database.list_collection_names())
        row = self.call('penalty/data/?search=old', token=self.officer)['challans'][0]
        self.assertEqual((row['plate'], row['owner']['name'], row['title'], row['status'], row['confidence']),
                         ('GJ01AB1234', 'Old Owner', 'Over the speed limit', 'overdue', 0.92))
        self.assertTrue(row['seen_at'].startswith('2025-09-01T04:30'))
        self.assertEqual(db.users.find_one({'user_id': 'USR000001'})['mobile_number'], '9876500001')
        self.assertEqual(db.vehicles.count_documents({}), 1)
        self.assertNotIn('face_data', db.users.find_one({'user_id': 'USR000002'}))
        self.assertIn('already in the new form', run('upgrade_data', yes=True))
