from datetime import timedelta
from unittest import mock

from django.test import override_settings

from common import auth, db
from common.auth import make_token

from .base import ApiTest


class OfficerLogin(ApiTest):
    def test_right_password_gives_a_token_that_works(self):
        reply = self.call('authentication/login/', {'username': 'Asha', 'password': 'right-password'})
        self.assertEqual(reply['officer'], {'name': 'Asha'})
        self.call('dashboard/stats/', token=reply['token'])

    def test_wrong_password_and_unknown_id_get_the_same_answer(self):
        one = self.call('authentication/login/', {'username': 'asha', 'password': 'wrong'}, expect=401)
        two = self.call('authentication/login/', {'username': 'nobody', 'password': 'wrong'}, expect=401)
        self.assertEqual(one, two)

    def test_guessing_is_stopped_after_ten_tries(self):
        for _ in range(10):
            self.call('authentication/login/', {'username': 'asha', 'password': 'wrong'}, expect=401)
        self.call('authentication/login/', {'username': 'asha', 'password': 'right-password'}, expect=429)

    def test_a_query_instead_of_a_password_is_not_accepted(self):
        self.call('authentication/login/', {'username': {'$ne': ''}, 'password': {'$ne': ''}}, expect=400)


class WhoMayDoWhat(ApiTest):
    OFFICER_ONLY = ['dashboard/stats/', 'dashboard/violation-trends/', 'livefeed/cameras/', 'penalty/data/',
                    'livedetection/violations/', 'livedetection/model/', 'livedetection/training-status/',
                    'documents/search/', 'documents/waiting/', 'documents/vehicle/GJ01ZZ4821/', 'userdisputes/history/']
    CITIZEN_ONLY = ['userdashboard/profile/USR-1/', 'userdashboard/messages/USR-1/', 'userviolations/history/USR-1/',
                    'userdisputes/history/USR-1/', 'uservehicles/list/USR-1/']

    def test_nobody_gets_in_without_a_token(self):
        for address in self.OFFICER_ONLY + self.CITIZEN_ONLY:
            with self.subTest(address):
                self.call(address, expect=401)
                self.call(address, token='made-up', expect=401)

    def test_a_citizen_is_not_an_officer_and_an_officer_is_not_a_citizen(self):
        for address in self.OFFICER_ONLY:
            with self.subTest(address):
                self.call(address, token=self.officer)
                self.call(address, token=self.kiran, expect=403)
        for address in self.CITIZEN_ONLY:
            with self.subTest(address):
                self.call(address, token=self.kiran)
                self.call(address, token=self.officer, expect=403)

    def test_a_citizen_cannot_open_the_page_of_somebody_else(self):
        for address in self.CITIZEN_ONLY:
            with self.subTest(address):
                self.call(address, token=self.farida, expect=403)

    def test_a_token_ends_after_eight_hours_and_a_changed_one_is_worthless(self):
        with mock.patch('django.core.signing.time.time', return_value=db.now().timestamp() - 8 * 3600 - 60):
            old = make_token('officer', 'asha')
        self.assertIn('ended', self.call('dashboard/stats/', token=old, expect=401)['error'])
        self.call('dashboard/stats/', token=self.officer[:-2] + 'xx', expect=401)


@override_settings(DEMO_MODE=True)
class CitizenLogin(ApiTest):
    def code(self, mobile):
        return self.call('userlogin/send-otp/', {'mobile_number': mobile})['demo_code']

    def test_a_known_number_gets_in_with_its_code(self):
        reply = self.call('userlogin/verify-otp/', {'mobile_number': '98765 43210', 'code': self.code('9876543210')})
        self.assertEqual(reply['user']['user_id'], 'USR-1')
        self.call('userviolations/history/USR-1/', token=reply['token'])

    def test_a_code_works_only_once_and_not_after_three_wrong_tries(self):
        code = self.code('9876543210')
        self.call('userlogin/verify-otp/', {'mobile_number': '9876543210', 'code': code})
        self.call('userlogin/verify-otp/', {'mobile_number': '9876543210', 'code': code}, expect=400)
        code = self.code('9876543211')
        wrong = '000000' if code != '000000' else '111111'
        for _ in range(3):
            self.call('userlogin/verify-otp/', {'mobile_number': '9876543211', 'code': wrong}, expect=400)
        self.call('userlogin/verify-otp/', {'mobile_number': '9876543211', 'code': code}, expect=400)

    @override_settings(DEMO_MODE=False)
    def test_the_code_is_never_in_the_reply_outside_demo_mode(self):
        reply = self.call('userlogin/send-otp/', {'mobile_number': '9876543210'}, expect=503)
        self.assertNotIn('demo_code', reply)

    def test_a_new_number_registers_with_the_ticket_from_its_code(self):
        reply = self.call('userlogin/verify-otp/', {'mobile_number': '9000000001', 'code': self.code('9000000001')})
        self.assertTrue(reply['new'])
        person = {'name': 'Ila Trivedi', 'dl_number': 'GJ01 20190012345'}
        self.call('userlogin/register/', {**person, 'ticket': 'made-up'}, expect=401)
        made = self.call('userlogin/register/', {**person, 'ticket': reply['ticket']})
        self.assertEqual(made['user']['name'], 'Ila Trivedi')
        self.call('userlogin/register/', {**person, 'ticket': reply['ticket']}, expect=409)

    def test_the_ticket_ends(self):
        with mock.patch('django.core.signing.time.time', return_value=db.now().timestamp() - 3600):
            ticket = auth.make_ticket('9000000002')
        self.call('userlogin/register/', {'name': 'Late', 'dl_number': 'GJ01 20190012346', 'ticket': ticket},
                  expect=401)
        self.assertLess(timedelta(minutes=auth.TICKET_MINUTES), timedelta(hours=1))
