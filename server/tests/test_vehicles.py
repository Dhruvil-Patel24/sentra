from datetime import timedelta

from django.utils import timezone

from common import db, plates

from .base import FOLDER, ApiTest


class Plates(ApiTest):
    def test_what_counts_as_a_plate(self):
        for good in ('GJ 01 AB 1234', 'gj1c0007', 'DL3CAF1234', '22 BH 1234 AA', 'MH12DE1433'):
            self.assertTrue(plates.is_valid(good), good)
        for bad in ('', 'GJ01AB123', 'XX01AB1234', '22BH123AA', 'GJ01AB12345'):
            self.assertFalse(plates.is_valid(bad), bad)

    def test_letters_and_digits_that_look_alike_are_put_right_by_their_place(self):
        for raw, right in (('GJO1AB1234', 'GJ01AB1234'), ('6J01A81234', 'GJ01AB1234'), ('INDMH12DE1433', 'MH12DE1433'),
                           ('GJ01AB12S4', 'GJ01AB1254'), ('22BH1234AA', '22BH1234AA')):
            self.assertEqual(plates.best_fit(plates.signs(raw))[0], right)
        for words in ('', 'HELLO', 'NOENTRY'):
            self.assertEqual(plates.best_fit(plates.signs(words)), ('', 0.0))

    def test_a_plate_that_was_read_correctly_is_never_changed(self):
        for plate in ('GJ01AB1234', 'DL3SAB1234', 'GJ1BC1234', 'KL7X7513', '22BH1234AA', 'TN18B8479'):
            self.assertEqual(plates.best_fit(plates.signs(plate)), (plate, plates.best_fit(plates.signs(plate))[1]))

    def test_an_unclear_plate_is_less_sure_than_a_clear_one(self):
        clear, unclear = (plates.best_fit(plates.signs(raw))[1] for raw in ('GJ01AB1234', 'I6JOIA81Z3A'))
        self.assertGreater(clear, unclear + 0.2)

    def test_plates_are_written_in_groups(self):
        self.assertEqual(plates.pretty('gj01ab1234'), 'GJ 01 AB 1234')
        self.assertEqual(plates.pretty('22BH1234AA'), '22 BH 1234 AA')


class Vehicles(ApiTest):
    def add(self, plate, token=None, user='USR-1', expect=200):
        return self.call(f'uservehicles/add/{user}/', {'plate': plate, 'vehicle_type': 'Motorcycle'},
                         token or self.kiran, expect=expect)

    def send(self, vehicle, kind='rc', days=300, expect=200):
        return self.call('uservehicles/upload-document/USR-1/', {
            'vehicle_id': vehicle, 'kind': kind, 'expires_at': f'{timezone.localdate() + timedelta(days=days)}'},
            self.kiran, files={'file': self.photo()}, expect=expect)

    def check(self, vehicle, kind='rc', ok=True, reason='', expect=200):
        return self.call('documents/check/', {'vehicle_id': vehicle, 'kind': kind, 'ok': ok, 'reason': reason},
                         self.officer, expect=expect)

    def test_a_new_vehicle_shows_its_challans_only_after_the_officer_checked_the_rc(self):
        self.issue('GJ05AB1234')
        car = self.add('GJ 05 AB 1234')['vehicle_id']
        self.assertEqual(self.call('userviolations/history/USR-1/', token=self.kiran)['challans'], [])
        self.send(car)
        waiting = self.call('documents/waiting/', token=self.officer)['papers']
        self.assertEqual([(p['plate'], p['name'], p['owner']) for p in waiting], [('GJ05AB1234', 'RC', 'Kiran Parmar')])
        self.assertEqual(self.status(waiting[0]['file']), 200)
        self.check(car)
        self.assertEqual(len(self.call('userviolations/history/USR-1/', token=self.kiran)['challans']), 1)
        self.check(car, expect=409)

    def test_a_stranger_learns_nothing_about_the_challans_of_a_vehicle(self):
        self.issue('GJ05AB1234', due_at=timezone.now() - timedelta(days=1))
        car = self.add('GJ05AB1234')['vehicle_id']
        self.assertEqual(self.send(car, 'puc')['state'], 'sent')

    def test_a_refused_renewal_leaves_the_accepted_paper_in_place(self):
        car = self.add('GJ05AB1234')['vehicle_id']
        paper = lambda: next(v for v in self.call('uservehicles/list/USR-1/', token=self.kiran)['vehicles']
                             if v['vehicle_id'] == car)['papers']['insurance']
        self.send(car, 'insurance', days=12)
        self.check(car, 'insurance')
        ends = paper()['expires_at']
        self.send(car, 'insurance', days=370)
        self.send(car, 'insurance', days=371)
        self.check(car, 'insurance', ok=False, reason='The photo is blurred.')
        self.assertEqual((paper()['state'], paper()['expires_at']), ('checked', ends))

    def test_a_refused_paper_needs_a_reason_that_the_owner_can_read(self):
        car = self.add('GJ05AB1234')['vehicle_id']
        self.send(car)
        self.check(car, ok=False, expect=400)
        self.check(car, ok=False, reason='The photo is blurred.')
        mine = [v for v in self.call('uservehicles/list/USR-1/', token=self.kiran)['vehicles'] if v['vehicle_id'] == car]
        self.assertEqual((mine[0]['confirmed'], mine[0]['papers']['rc']['state']), (False, 'refused'))
        self.assertIn('blurred', mine[0]['papers']['rc']['reason'])

    def test_nobody_can_take_over_a_registered_vehicle(self):
        self.add('GJ18ZZ0734', expect=409)
        self.add('GJ01ZZ4821', expect=409)
        self.add('GJ05AB1234')
        # without a paper it was only a claim, so the real owner can still add it
        self.add('GJ05AB1234', self.farida, 'USR-2')
        self.assertEqual(db.vehicles.find_one({'plate_number': 'GJ05AB1234'})['owner_id'], 'USR-2')

    def test_a_paper_must_still_be_valid_and_belong_to_an_own_vehicle(self):
        self.send('VEH-GJ01ZZ4821', 'insurance', days=-1, expect=400)
        self.send('VEH-GJ18ZZ0734', 'insurance', expect=404)
        self.send('VEH-GJ01ZZ4821', 'passport', expect=404)

    def test_no_new_puc_while_a_challan_is_overdue(self):
        number = self.issue(due_at=db.now() - timedelta(days=1))
        self.assertEqual(self.send('VEH-GJ01ZZ4821', 'puc', expect=409)['code'], 'overdue')
        self.send('VEH-GJ01ZZ4821', 'insurance')
        self.call('userviolations/pay/USR-1/', {'violation_id': number, 'method': 'UPI'}, self.kiran)
        self.send('VEH-GJ01ZZ4821', 'puc')

    def test_no_record_is_a_real_answer(self):
        self.assertEqual(self.call('documents/search/?q=MH12DE1433', token=self.officer), {'vehicles': [], 'total': 0})
        self.call('documents/vehicle/MH12DE1433/', token=self.officer, expect=404)
        found = self.call('documents/search/?q=farida', token=self.officer)
        self.assertEqual([v['plate'] for v in found['vehicles']], ['GJ18ZZ0734'])

    def test_asking_for_a_paper_reaches_the_owner_once(self):
        self.call('documents/send-notice/', {'vehicle_id': 'VEH-GJ01ZZ4821', 'kind': 'puc'}, self.officer)
        self.call('documents/send-notice/', {'vehicle_id': 'VEH-GJ01ZZ4821', 'kind': 'puc'}, self.officer, expect=409)
        message = self.call('userdashboard/messages/USR-1/', token=self.kiran)['messages'][0]
        self.assertIn('PUC', message['text'])
        self.call('userdashboard/messages/USR-1/', {'id': message['id']}, self.kiran)
        self.assertEqual(self.call('userdashboard/messages/USR-1/', token=self.kiran)['messages'], [])


class Files(ApiTest):
    def test_a_file_needs_its_signed_address(self):
        from common import media
        path = media.save_paper(self.photo().read(), 'papers')
        self.assertEqual(self.status(media.address(path)), 200)
        self.assertEqual(self.status(f'/api/media/{path}'), 404)
        self.assertEqual(self.status(media.address(path)[:-3] + 'xx/'), 404)

    def test_not_even_a_signed_address_leaves_the_folder(self):
        from common import media
        inside = media.save_paper(self.photo().read(), 'papers')
        outside = FOLDER.parent / 'sentra-outside.jpg'
        outside.write_bytes((FOLDER / inside).read_bytes())
        self.addCleanup(outside.unlink)
        self.assertEqual(self.status(media.address(inside)), 200)
        self.assertEqual(self.status(media.address('../sentra-outside.jpg')), 404)
        self.assertEqual(self.status(media.address(str(outside))), 404)
