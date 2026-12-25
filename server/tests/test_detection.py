"""Following riders, voting and opening cases. The model itself is replaced by made-up boxes."""
from unittest import mock

import cv2
import numpy as np

from common import db
from livedetection import detector, stream, training, versions
from livedetection.follow import Follower

from .base import ApiTest

PICTURE = np.full((720, 1280, 3), 120, np.uint8)
CARD = {'name': 'helmet-v9', 'curve': {'sure': [0.3, 0.7, 0.95], 'right': [0.7, 0.94, 0.99],
                                       'caught': [0.9, 0.8, 0.3]}}


def rider(x=600, heads=('none',), sure=0.92, plate=True, size=1.0):
    """A two-wheeler whose middle is at x, with one head for each word in heads."""
    wide, high = 200 * size, 420 * size
    box = [x - wide / 2, 200, x + wide / 2, 200 + high]
    return {
        'box': box, 'conf': 0.95,
        'heads': [{'box': [x - 30 + 45 * n, 205, x + 25 + 45 * n, 270], 'conf': sure, 'state': state}
                  for n, state in enumerate(heads)],
        'plate': {'box': [x - 45, 200 + high * 0.7, x + 45, 200 + high * 0.7 + 26], 'conf': 0.9} if plate else None,
    }


class Voting(ApiTest):
    def setUp(self):
        super().setUp()
        self.clock = 1000.0
        self.scene, self.text = [], ('GJ01ZZ4821', 0.9)
        self.card = CARD
        self.stream = stream.Stream('SG Highway, Iscon side')
        for target, new in (
                ('livedetection.stream.detector.look', self.see),
                ('livedetection.stream.detector.current', lambda: self.card),
                ('livedetection.stream.time.monotonic', lambda: self.clock),
                ('livedetection.stream.plate_reader.later', self.read)):
            patch = mock.patch(target, new)
            patch.start()
            self.addCleanup(patch.stop)

    def see(self, picture):
        riders = [r for r in self.scene if 'heads' in r]
        return {'riders': riders, 'people': [r for r in self.scene if 'heads' not in r], 'card': self.card}

    def read(self, crop, done):
        done(*self.text)
        return True

    def frames(self, count, *scene, gap=0.1):
        self.scene, reply = list(scene), None
        for _ in range(count):
            self.clock += gap
            reply = self.stream.look(PICTURE)
        return reply['tracks']

    def cases(self):
        return list(db.violations.find().sort('created_at', 1))

    def test_one_frame_never_makes_a_case(self):
        for frames in (1, 6):
            self.frames(frames, rider())
        self.assertEqual(self.cases(), [])

    def test_eight_of_ten_frames_make_exactly_one_case(self):
        track = self.frames(40, rider())[0]
        case = self.cases()[0]
        self.assertEqual(len(self.cases()), 1)
        self.assertEqual((track['state'], track['agree'], track['case']), ('none', 10, case['violation_id']))
        self.assertEqual((case['status'], case['plate_number'], case['offences']),
                         ('waiting', 'GJ01ZZ4821', ['no_helmet']))
        self.assertGreaterEqual(case['agree'], 8)
        shown = self.call('livedetection/violations/', token=self.officer)['cases'][0]
        for part in ('frame', 'head', 'plate'):
            self.assertEqual(self.status(shown['photo'][part]), 200)

    def test_after_a_cut_nobody_inherits_the_plate_of_the_rider_before(self):
        dice = np.random.default_rng(3)
        places = [cv2.resize(dice.integers(0, 255, (9, 16, 3), np.uint8), (1280, 720)) for _ in range(2)]
        numbers = []
        for place, plate in zip(places, ('GJ01ZZ4821', 'GJ05AB1234')):
            self.text = (plate, 0.9)
            with mock.patch(f'{__name__}.PICTURE', place):
                numbers.append(self.frames(20, rider())[0]['id'])
        self.assertNotEqual(*numbers)
        self.assertEqual([case['plate_number'] for case in self.cases()], ['GJ01ZZ4821', 'GJ05AB1234'])

    def test_a_rider_with_a_helmet_leaves_no_trace(self):
        track = self.frames(30, rider(heads=('helmet',)))[0]
        self.assertEqual((track['state'], track['plate']['state']), ('helmet', 'none'))
        self.assertEqual(self.cases(), [])

    def test_three_bad_frames_of_ten_are_too_many(self):
        for _ in range(8):
            self.frames(7, rider())
            self.frames(3, rider(heads=('helmet',)))
        self.assertEqual(self.cases(), [])

    def test_heads_below_the_chosen_level_do_not_count(self):
        self.frames(30, rider(sure=0.65))
        self.assertEqual(self.cases(), [])

    def test_the_same_plate_is_reported_once_in_ten_minutes(self):
        self.frames(20, rider())
        self.frames(30)  # gone
        track = self.frames(20, rider(x=300))[0]
        self.assertEqual((track['case'], len(self.cases())), ('known', 1))

    def test_without_a_readable_plate_the_same_spot_is_reported_once(self):
        self.text = ('', 0)
        self.frames(30, rider())
        self.frames(25)
        self.frames(30, rider())
        self.assertEqual([c['plate_number'] for c in self.cases()], [''])
        self.frames(30, rider(), rider(x=1000))
        self.assertEqual(len(self.cases()), 2)

    def test_a_case_waits_for_the_plate_that_is_being_read(self):
        waiting = []
        with mock.patch('livedetection.stream.plate_reader.later', lambda crop, done: waiting.append(done) or True):
            self.frames(40, rider())
            self.assertEqual((self.cases(), len(waiting)), ([], 1))
            waiting.pop()('GJ01ZZ4821', 0.9)
            self.frames(1, rider())
            waiting.pop()('GJ01ZZ4821', 0.9)
            self.frames(1, rider())
        self.assertEqual([c['plate_number'] for c in self.cases()], ['GJ01ZZ4821'])

    def test_the_plate_that_most_frames_read_wins(self):
        answers = [('GJ01ZZ4821', 0.7), ('GJ01ZZ4827', 0.7)] + [('GJ01ZZ4821', 0.8)] * 9
        with mock.patch('livedetection.stream.plate_reader.later', lambda crop, done: done(*answers.pop(0)) or True):
            self.frames(40, rider())
        self.assertEqual([c['plate_number'] for c in self.cases()], ['GJ01ZZ4821'])

    def test_three_heads_are_an_offence_of_their_own(self):
        self.frames(30, rider(heads=('helmet', 'helmet', 'helmet')))
        self.assertEqual(self.cases()[0]['offences'], ['triple_riding'])

    def test_people_who_are_not_on_a_two_wheeler_never_become_a_case(self):
        person = {'box': [100, 100, 200, 220], 'conf': 0.97, 'state': 'none'}
        self.assertEqual(self.frames(30, person)[0]['kind'], 'person')
        self.assertEqual(self.cases(), [])

    def test_a_model_below_the_goal_opens_no_cases(self):
        self.card = {**CARD, 'curve': {**CARD['curve'], 'right': [0.5, 0.8, 0.85]}}
        self.assertEqual(self.frames(40, rider())[0]['state'], 'none')
        self.assertEqual(self.cases(), [])
        self.card = None
        self.frames(40, rider())
        self.assertEqual(self.cases(), [])

    def test_two_riders_side_by_side_keep_their_own_votes(self):
        for step in range(30):
            left, right = self.frames(1, rider(x=300 + 6 * step), rider(x=900 - 6 * step, heads=('helmet',)))
        self.assertEqual((left['state'], right['state']), ('none', 'helmet'))
        self.assertEqual(len(self.cases()), 1)

    def test_riders_are_counted_once_when_they_have_left(self):
        self.frames(20, rider(), rider(x=1000, heads=('helmet',)))
        self.frames(25)
        today = self.call('dashboard/stats/', token=self.officer)['today']
        self.assertEqual((today['riders'], today['bare']), (2, 1))


class Following(ApiTest):
    def test_a_fast_rider_keeps_the_number_at_five_frames_a_second(self):
        follower, now, numbers = Follower(), 0.0, set()
        for step in range(20):
            now += 0.2
            here, _ = follower.update([rider(x=150 + 50 * step)], [], 0.7, now)
            numbers.add(here[0].id)
        self.assertEqual(numbers, {1})

    def test_a_short_gap_keeps_the_votes_and_a_long_one_does_not(self):
        follower = Follower()
        follower.update([rider()], [], 0.7, 0.0)
        here, _ = follower.update([rider()], [], 0.7, 1.0)
        self.assertEqual(here[0].id, 1)
        follower.update([], [], 0.7, 3.0)
        here, _ = follower.update([rider()], [], 0.7, 3.1)
        self.assertEqual(here[0].id, 2)


class Belonging(ApiTest):
    def test_heads_and_plates_go_to_the_two_wheeler_they_are_on(self):
        riders, people = detector.group([
            ('rider', [100, 100, 300, 500], 0.9), ('rider', [500, 100, 700, 500], 0.9),
            ('no_helmet', [170, 110, 220, 170], 0.9), ('helmet', [570, 110, 620, 170], 0.5),
            ('plate', [180, 380, 230, 400], 0.8), ('no_helmet', [900, 100, 950, 170], 0.9),
            ('helmet', [180, 420, 230, 480], 0.9)])  # the last one hangs at the side of the vehicle
        self.assertEqual([[h['state'] for h in r['heads']] for r in riders], [['none'], ['unsure']])
        self.assertEqual([bool(r['plate']) for r in riders], [True, False])
        self.assertEqual(len(people), 2)

    def test_someone_beside_a_parked_two_wheeler_is_not_riding_it(self):
        bike, on_it, beside = [100, 300, 300, 500], [140, 150, 260, 420], [330, 140, 420, 500]
        self.assertTrue(detector.sits_on(on_it, bike))
        self.assertFalse(detector.sits_on(beside, bike))
        joined = detector.riders_from([('motorcycle', bike, 0.8), ('person', on_it, 0.9), ('person', beside, 0.9)])
        self.assertEqual([r[1] for r in joined], [[100, 150, 300, 500]])


class Model(ApiTest):
    def test_the_level_decides_how_many_cases_are_right(self):
        self.assertEqual(versions.at(CARD, 0.7), (0.94, 0.8))
        self.assertTrue(versions.good_enough(CARD, 0.7))
        self.assertFalse(versions.good_enough(CARD, 0.5))
        self.call('livedetection/model/', {'sure': 0.8}, self.officer)
        self.assertEqual(versions.threshold(CARD), 0.8)
        for wrong in (3, 0.5):  # heads below 60% are 'not sure' and never count
            self.call('livedetection/model/', {'sure': wrong}, self.officer, expect=400)

    def test_the_first_level_comes_from_the_scores_of_the_model(self):
        def start(*right, caught=(0.9, 0.8, 0.6, 0.3)):
            return versions.start_at({'curve': {'sure': [0.5, 0.7, 0.8, 0.9], 'right': right, 'caught': caught}})
        self.assertEqual(start(0.8, 0.91, 0.89, 0.95), 0.9)  # one lucky level below a bad one does not count
        self.assertEqual(start(0.92, 0.93, 0.94, 0.95), 0.6)
        self.assertEqual(start(0.5, 0.6, 0.7, 0.8), versions.START_AT)
        self.assertEqual(start(0.5, 0.6, 0.92, 1, caught=(0.9, 0.8, 0.6, 0.01)), 0.8)

    def test_a_model_that_finds_nobody_is_not_a_perfect_one(self):
        useless = {'curve': {'sure': [0.3, 0.95], 'right': [1.0, 1.0], 'caught': [0.0, 0.0]}}
        self.assertEqual(versions.start_at(useless), versions.START_AT)
        self.assertFalse(versions.good_enough(useless, 0.7))

    def test_a_model_that_was_just_trained_is_used_without_a_restart(self):
        with mock.patch('livedetection.detector.versions.in_use', side_effect=[None, CARD]), \
                mock.patch('livedetection.detector._loaded', {}), \
                mock.patch('livedetection.detector.time.monotonic', side_effect=[10, 10, 12, 16, 16]):
            self.assertEqual([detector.current() for _ in range(3)], [None, None, CARD])

    def test_all_photos_of_one_place_are_on_the_same_side(self):
        import pathlib
        sides = {training.side_of(pathlib.Path(f'iscon__{n}.jpg')) for n in range(50)}
        self.assertEqual(len(sides), 1)
        many = [training.side_of(pathlib.Path(f'place{n}__1.jpg')) for n in range(1000)]
        self.assertTrue(110 < many.count('test') < 190 and 110 < many.count('val') < 190)

    def test_training_without_photos_says_what_to_do(self):
        import tempfile
        with self.settings(DATASET_DIR=tempfile.mkdtemp()):
            reply = self.call('livedetection/train-model/', {}, self.officer, expect=409)
        self.assertIn('no labelled photos', reply['error'])
