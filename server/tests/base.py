"""
Shared by all tests: a clean MongoDB database whose name ends in _test, and short ways to call the API.

    python manage.py test
"""
import io
import json
import shutil
import tempfile
from pathlib import Path

from django.contrib.auth.hashers import make_password
from django.test import SimpleTestCase, override_settings
from PIL import Image

from common import challans, db
from common.auth import make_token

FOLDER = Path(tempfile.gettempdir()) / 'sentra-test-media'


@override_settings(MEDIA_ROOT=FOLDER)
class ApiTest(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        assert db.database.name.endswith('_test')  # never the real data
        db.ensure_indexes()

    @classmethod
    def tearDownClass(cls):
        db.client.drop_database(db.database.name)
        shutil.rmtree(FOLDER, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        for name in db.database.list_collection_names():
            db.database[name].delete_many({})
        db.officers.insert_one({'username': 'asha', 'name': 'Asha', 'password': make_password('right-password')})
        self.officer = make_token('officer', 'asha')
        self.kiran = self.citizen('USR-1', 'Kiran Parmar', '9876543210')
        self.farida = self.citizen('USR-2', 'Farida Shaikh', '9876543211')
        self.car('GJ01ZZ4821', 'USR-1')
        self.car('GJ18ZZ0734', 'USR-2')

    # ---------- Calls ----------

    def call(self, address, data=None, token=None, method=None, files=None, expect=200):
        method = method or ('POST' if data is not None or files else 'GET')
        more = {'headers': {'Authorization': f'Bearer {token}'}} if token else {}
        if files:
            reply = self.client.post(f'/api/{address}', {**(data or {}), **files}, **more)
        elif method == 'GET':
            reply = self.client.get(f'/api/{address}', **more)
        else:
            reply = self.client.generic(method, f'/api/{address}', json.dumps(data or {}),
                                        content_type='application/json', **more)
        self.assertEqual(reply.status_code, expect, reply.content[:300])
        return json.loads(reply.content) if 'json' in reply['Content-Type'] else reply

    def status(self, address):
        """The status of a stored file. It is closed again, because Windows does not delete open files."""
        reply = self.client.get(address)
        reply.close()
        return reply.status_code

    # ---------- Things to test with ----------

    @staticmethod
    def citizen(user_id, name, mobile):
        db.users.insert_one({'user_id': user_id, 'name': name, 'mobile_number': mobile, 'dl_number': 'GJ0120190012342',
                             'created_at': db.now()})
        return make_token('citizen', user_id)

    @staticmethod
    def car(plate, owner, confirmed=True):
        db.vehicles.insert_one({'vehicle_id': f'VEH-{plate}', 'owner_id': owner, 'plate_number': plate,
                                'vehicle_type': 'Scooter', 'created_at': db.now(),
                                'confirmed_at': db.now() if confirmed else None})

    @staticmethod
    def case(plate='GJ01ZZ4821', offences=('no_helmet',), **more):
        number = f"SN-{db.next_number('case', 1001)}"
        db.violations.insert_one({'violation_id': number, 'status': 'waiting', 'offences': list(offences),
                                  'plate_number': plate, 'created_at': db.now(), 'updated_at': db.now(),
                                  'place': 'SG Highway', 'log': [challans.line('Seen by the camera')], **more})
        return number

    def issue(self, plate='GJ01ZZ4821', offences=('no_helmet',), **more):
        number = self.case(plate, offences)
        self.call('livedetection/violations/', token=self.officer)
        self.call('livedetection/process-violation/', {'id': number, 'action': 'approve', 'plate': plate,
                                                       'offences': list(offences)}, self.officer)
        if more:
            db.violations.update_one({'violation_id': number}, {'$set': more})
        return number

    @staticmethod
    def photo(name='photo.jpg', size=(640, 480), kind='JPEG'):
        file = io.BytesIO()
        Image.new('RGB', size, '#7788AA').save(file, kind)
        file.seek(0)
        file.name = name
        return file
