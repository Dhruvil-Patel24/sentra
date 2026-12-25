from datetime import timedelta

from common import db, fines

from .base import ApiTest


class Review(ApiTest):
    def decide(self, number, action, expect=200, **more):
        return self.call('livedetection/process-violation/', {'id': number, 'action': action, **more}, self.officer,
                         expect=expect)

    def test_approving_makes_a_challan_that_the_owner_sees(self):
        number = self.case(offences=('no_helmet', 'triple_riding'))
        reply = self.decide(number, 'approve', plate='gj 01 zz 4821', offences=['triple_riding', 'no_helmet'])
        self.assertEqual(reply['owner'], 'Kiran Parmar')
        challan = self.call('userviolations/history/USR-1/', token=self.kiran)['challans'][0]
        self.assertEqual((challan['id'], challan['status'], challan['is_new']), (number, 'unpaid', True))
        self.assertEqual(challan['amounts'], {'fine': 600, 'late': 0, 'total': 600})
        self.assertIn(number, self.call('userdashboard/messages/USR-1/', token=self.kiran)['messages'][0]['text'])
        self.assertEqual(self.call('livedetection/violations/', token=self.officer)['cases'], [])

    def test_the_owner_sees_nothing_before_an_officer_has_approved(self):
        number = self.case()
        self.assertEqual(self.call('userviolations/history/USR-1/', token=self.kiran)['challans'], [])
        self.call(f'userviolations/details/USR-1/{number}/', token=self.kiran, expect=404)
        self.call(f'penalty/details/{number}/', token=self.officer, expect=404)

    def test_a_wrong_plate_or_no_offence_is_refused(self):
        number = self.case(plate='')
        for plate in ('', 'GJ 1 48', 'ZZ01AB1234'):
            self.decide(number, 'approve', 400, plate=plate, offences=['no_helmet'])
        self.decide(number, 'approve', 400, plate='GJ01ZZ4821', offences=[])
        self.decide(number, 'approve', 400, plate='GJ01ZZ4821', offences=['speeding'])

    def test_two_clicks_give_one_challan(self):
        number = self.case()
        self.decide(number, 'approve', plate='GJ01ZZ4821', offences=['no_helmet'])
        self.decide(number, 'approve', 409, plate='GJ01ZZ4821', offences=['no_helmet'])
        self.decide(number, 'reject', 409, reason='A helmet is worn')
        self.assertEqual(db.notifications.count_documents({}), 1)

    def test_a_rejection_needs_one_of_the_reasons_and_can_be_undone(self):
        number = self.case()
        self.decide(number, 'reject', 400, reason='I feel like it')
        self.decide(number, 'reject', reason='The rider wears a turban, which the law allows')
        self.decide(number, 'undo')
        self.assertEqual(len(self.call('livedetection/violations/', token=self.officer)['cases']), 1)

    def test_undo_takes_back_the_message_but_only_for_a_minute(self):
        number = self.issue()
        self.decide(number, 'undo')
        self.assertEqual(db.notifications.count_documents({}), 0)
        self.assertNotIn('fine_amount', db.violations.find_one({'violation_id': number}))
        self.decide(number, 'approve', plate='GJ01ZZ4821', offences=['no_helmet'])
        db.violations.update_one({'violation_id': number}, {'$set': {'updated_at': db.now() - timedelta(minutes=2)}})
        self.decide(number, 'undo', 409)

    def test_undo_brings_back_what_the_camera_read_and_ends_when_something_else_happened(self):
        number = self.case(plate='GJ01ZZ4820')
        self.decide(number, 'approve', plate='GJ01ZZ4821', offences=['no_helmet'])
        self.decide(number, 'undo')
        self.assertEqual(db.violations.find_one({'violation_id': number})['plate_number'], 'GJ01ZZ4820')
        self.decide(number, 'approve', plate='GJ01ZZ4821', offences=['no_helmet'])
        self.call(f'penalty/remind/{number}/', {}, self.officer)
        self.decide(number, 'undo', 409)

    def test_a_vehicle_that_is_not_registered_gets_its_owner_later(self):
        number = self.issue('GJ05AB1234')
        self.assertIsNone(self.call(f'penalty/details/{number}/', token=self.officer)['owner'])
        self.call(f'penalty/remind/{number}/', {}, self.officer, expect=409)


class OfficerList(ApiTest):
    def setUp(self):
        super().setUp()
        self.first = self.issue('GJ01ZZ4821')
        self.late = self.issue('GJ18ZZ0734', due_at=db.now() - timedelta(days=1))
        self.stranger = self.issue('GJ05AB1234')

    def found(self, query=''):
        return self.call(f'penalty/data/?{query}', token=self.officer)

    def test_counts_cover_every_challan_and_filters_work_on_the_server(self):
        reply = self.found()
        self.assertEqual(reply['counts'], {'all': 3, 'unpaid': 2, 'overdue': 1})
        self.assertEqual([c['id'] for c in self.found('status=overdue')['challans']], [self.late])
        self.assertEqual(self.found('status=paid')['challans'], [])

    def test_search_by_plate_owner_and_number(self):
        for words, number in (('gj 01 zz', self.first), ('farida', self.late), (self.stranger.lower(), self.stranger)):
            self.assertEqual([c['id'] for c in self.found(f'search={words}')['challans']], [number], words)

    def test_search_text_is_never_a_pattern(self):
        self.assertEqual(self.found('search=.*')['challans'], [])
        self.assertEqual(self.found('search=(((')['challans'], [])

    def test_pages(self):
        for _ in range(22):
            self.issue('GJ05AB1234')
        reply = self.found('page=2')
        self.assertEqual((reply['pages'], len(reply['challans'])), (2, 5))

    def test_reminder_once_a_day_and_cancelling(self):
        self.call(f'penalty/remind/{self.first}/', {}, self.officer)
        self.call(f'penalty/remind/{self.first}/', {}, self.officer, expect=409)
        self.assertEqual(self.call(f'penalty/cancel/{self.first}/', {}, self.officer)['status'], 'cancelled')
        self.call(f'penalty/cancel/{self.first}/', {}, self.officer, expect=409)


class Paying(ApiTest):
    def pay(self, number, expect=200, method='UPI'):
        return self.call('userviolations/pay/USR-1/', {'violation_id': number, 'method': method}, self.kiran,
                         expect=expect)

    def test_paying_once_works_and_twice_does_not(self):
        number = self.issue()
        self.assertEqual(self.pay(number)['status'], 'paid')
        self.assertEqual(self.pay(number, 409)['code'], 'paid')
        self.assertEqual(db.payments.count_documents({}), 1)
        self.assertEqual(db.payments.find_one()['total'], 500)
        self.assertEqual(self.call('dashboard/stats/', token=self.officer)['today']['paid'], 500)

    def test_the_challan_of_somebody_else_cannot_be_seen_or_paid(self):
        number = self.issue('GJ18ZZ0734')
        self.pay(number, 404)
        self.call(f'userviolations/details/USR-1/{number}/', token=self.kiran, expect=404)

    def test_half_the_fine_is_added_after_180_days(self):
        number = self.issue(issued_at=db.now() - timedelta(days=fines.DAYS_TO_LATE_FEE + 1),
                            due_at=db.now() - timedelta(days=150))
        challan = self.call(f'userviolations/details/USR-1/{number}/', token=self.kiran)
        self.assertEqual((challan['status'], challan['amounts']), ('overdue', {'fine': 500, 'late': 250, 'total': 750}))
        self.assertEqual(self.pay(number)['amounts']['total'], 750)

    def test_unknown_ways_to_pay_are_refused(self):
        self.pay(self.issue(), 400, method='Barter')


class Disputes(ApiTest):
    def dispute(self, number, expect=200, **more):
        return self.call('userdisputes/submit/USR-1/', {
            'violation_id': number, 'reason': 'I was wearing a helmet', 'text': 'My helmet is black, look again.',
            **more}, self.kiran, method='POST', files={'file': self.photo()}, expect=expect)

    def answer(self, dispute, accept, reply='We looked at the photo again.', expect=200):
        return self.call(f'userdisputes/decide/{dispute}/', {'accept': accept, 'reply': reply}, self.officer,
                         expect=expect)

    def test_the_fine_is_on_hold_until_the_officer_answers(self):
        number = self.issue()
        dispute = self.dispute(number)['id']
        self.call('userviolations/pay/USR-1/', {'violation_id': number, 'method': 'UPI'}, self.kiran, expect=409)
        row = self.call('userdisputes/history/', token=self.officer)['disputes'][0]
        self.assertEqual((row['id'], row['by'], row['challan']['status']), (dispute, 'Kiran Parmar', 'disputed'))
        self.assertEqual(self.status(row['file']), 200)
        self.assertEqual(self.call(f'penalty/details/{number}/', token=self.officer)['open_dispute'], dispute)

    def test_accepting_cancels_the_challan(self):
        number = self.issue()
        self.answer(self.dispute(number)['id'], True)
        mine = self.call(f'userviolations/details/USR-1/{number}/', token=self.kiran)
        self.assertEqual((mine['status'], mine['dispute']['status']), ('cancelled', 'accepted'))
        self.assertIn('looked', mine['dispute']['reply'])

    def test_keeping_it_starts_the_30_days_again(self):
        number = self.issue(due_at=db.now() - timedelta(days=5))
        dispute = self.dispute(number)['id']
        self.answer(dispute, False, reply='', expect=400)
        self.answer(dispute, False)
        self.answer(dispute, True, expect=409)
        challan = db.violations.find_one({'violation_id': number})
        self.assertEqual(challan['status'], 'unpaid')
        self.assertGreater(challan['due_at'], db.now() + timedelta(days=29))

    def test_the_time_of_a_dispute_does_not_lead_to_a_late_fee(self):
        ago = lambda days: db.now() - timedelta(days=days)
        challan = {'fine_amount': 500, 'created_at': ago(185), 'issued_at': ago(185), 'due_at': ago(155),
                   'disputed_at': ago(25)}
        self.assertEqual(fines.amounts(challan, db.now())['late'], 0)
        challan |= {'answered_at': ago(0), 'due_at': fines.due_from(db.now())}
        self.assertEqual(fines.amounts(challan, db.now() + timedelta(days=29))['late'], 0)
        self.assertEqual(fines.amounts(challan, db.now() + timedelta(days=40))['late'], 250)

    def test_only_one_dispute_for_each_challan_and_only_with_words(self):
        number = self.issue()
        self.dispute(number, 400, text='no')
        self.dispute(number, 400, reason='Because')
        self.dispute(number)
        self.dispute(number, 409)

    def test_a_file_that_is_not_a_picture_is_refused_and_nothing_changes(self):
        number = self.issue()
        file = self.photo()
        file.truncate(0)
        file.write(b'<script>alert(1)</script>')
        file.seek(0)
        self.call('userdisputes/submit/USR-1/', {'violation_id': number, 'reason': 'Something else',
                                                 'text': 'Here is my proof'}, self.kiran, files={'file': file},
                  expect=400)
        self.assertEqual(db.violations.find_one({'violation_id': number})['status'], 'unpaid')
