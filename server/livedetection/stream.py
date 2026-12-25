"""
One camera, from its first frame to its last. The browser's webcam and a road camera both go through here:
look at the frame, follow the riders, let the frames vote, read the plate once, open a case.
"""
import threading
import time

import cv2
import numpy as np

from common import tallies

from . import cases, detector, plate_reader, versions
from .detector import area, shared
from .follow import FRAMES, NEEDED, Follower

PLATE_WIDTH = 56   # pixels a plate needs to be readable at all
PLATE_TRIES = 5
READ_FROM = 4      # frames against a rider before the plate is read. Nobody's plate is read without a reason.
OTHER_SCENE = 0.3   # two frames in a row that are less alike than this show different places
SAME_SPOT = 60     # seconds in which a rider without a readable plate is not reported again at the same spot


class Stream:
    def __init__(self, place, camera_id=None):
        self.place, self.camera_id = place, camera_id
        self.follower = Follower()
        self.leaving = []   # out of the picture, but their plate is still being read
        self.reported = []
        self.scene = None   # the last frame, tiny and grey
        self.lock = threading.Lock()
        self.used = time.monotonic()

    def look(self, picture):
        """One frame, a BGR picture. Returns what the live view draws."""
        with self.lock:
            started = self.used = time.monotonic()
            seen = detector.look(picture)
            card = seen['card']
            sure = versions.threshold(card)
            may_open = versions.good_enough(card, sure)
            before, self.scene = self.scene, tiny(picture)
            if before is not None and not alike(before, self.scene):
                # A cut in a film or a turned camera. Nobody may inherit the plate of whoever was there before.
                self.finish(self.follower.tracks, card, may_open)
                self.follower.tracks, self.reported = [], []
            here, gone = self.follower.update(seen['riders'], seen['people'], sure)
            for track in here:
                if track.kind == 'rider':
                    keep_best(track, picture)
                    read_plate(track, picture)
                    if may_open:
                        self.decide(track, card)
            self.finish(gone, card, may_open)
            high, wide = picture.shape[:2]
            return {
                'size': [wide, high],
                'took': round((time.monotonic() - started) * 1000),
                'tracks': [present(t) for t in here],
                'model': {'name': card['name'] if card else None, 'opens_cases': may_open, 'sure': sure},
            }

    def close(self):
        """The camera was switched off. Whoever was still in the picture is counted now."""
        with self.lock:
            card = detector.current()
            self.finish(self.follower.tracks, card, versions.good_enough(card, versions.threshold(card)), wait=False)
            self.follower.tracks = []

    def decide(self, track, card, last=False):
        """Opens the case once the votes are in. The plate gets a few more frames to come nearer."""
        offences = [name for name, on in (('no_helmet', track.bare), ('triple_riding', track.three)) if on]
        if track.case or not offences or not track.best:
            return
        if not last and not track.plate.settled:
            if track.plate.busy:
                return  # the answer comes in a moment
            if track.patience > 0:
                track.patience -= 1
                return
        plate = track.plate.text
        if not plate and self.was_here(track):
            track.case = 'known'
        else:
            sure = [c for c in track.surest if c]
            track.case = cases.open_case(
                track.best['picture'], track.best['rider'], offences, sum(sure) / len(sure) if sure else 0,
                self.place, self.camera_id, plate, track.plate.conf, max(track.agree, sum(track.threes)),
                card['name']) or 'known'
        track.best = None  # the picture is stored, the memory is free again
        self.reported.append(track)

    def was_here(self, track):
        """Did a rider at this spot already become a case a moment ago? Then the camera only lost sight of them."""
        self.reported = [t for t in self.reported if self.used - t.at < SAME_SPOT]
        return any(shared(t.seen['box'], track.first) > 0.5 * area(track.first) for t in self.reported)

    def finish(self, tracks, card, may_open, wait=True):
        tracks, self.leaving = tracks + self.leaving, []
        for track in tracks:
            if wait and track.plate.busy:
                self.leaving.append(track)
                continue
            if may_open and track.kind == 'rider':
                self.decide(track, card, last=True)
            if card and track.judged:
                tallies.count(track.agree >= FRAMES // 2)
            track.best = None


def tiny(picture):
    small = cv2.resize(cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY), (32, 18), interpolation=cv2.INTER_AREA)
    return small.astype(np.float32).ravel()


def alike(a, b):
    """The same scene? Riders and a shaking camera change a frame a little, a cut changes nearly all of it."""
    a, b = a - a.mean(), b - b.mean()
    size = float(np.linalg.norm(a) * np.linalg.norm(b))
    return size < 1 or float(a @ b) / size >= OTHER_SCENE


def keep_best(track, picture):
    """The frame an officer will see: a sure and large bare head, and better with the plate in it."""
    if track.votes[-1] != 'none' and not track.threes[-1]:
        return
    seen = track.seen
    value = max(h['conf'] * area(h['box']) ** 0.25 for h in seen['heads']) * (1.3 if seen['plate'] else 1)
    if not track.case and (not track.best or value > track.best['value']):
        track.best = {'value': value, 'picture': picture, 'rider': seen}


def read_plate(track, picture):
    box, plate = track.seen['plate'], track.plate
    if not box or plate.busy or plate.settled or track.case:
        return
    width = box['box'][2] - box['box'][0]
    if max(track.agree, sum(track.threes)) < READ_FROM or width < PLATE_WIDTH:
        return
    if plate.times >= PLATE_TRIES and width < plate.widest * 1.25:  # from now on only when it comes closer
        return
    plate.busy, plate.widest = True, max(plate.widest, width)
    crop = cases.cut(picture, [box['box']], plate_reader.AROUND).copy()
    if not plate_reader.later(crop, lambda text, conf: plate.add(text, conf, width)):
        plate.add('', 0, width)


def present(track):
    seen, plate = track.seen, track.plate
    return {
        'id': track.id, 'kind': track.kind, 'box': seen['box'], 'conf': seen['conf'], 'heads': seen['heads'],
        'plate': {'box': seen['plate']['box'] if seen['plate'] else None, 'state': plate.state,
                  'text': plate.text, 'conf': plate.conf} if track.kind == 'rider' else None,
        'votes': len(track.votes), 'agree': track.agree, 'needed': NEEDED, 'three': track.three,
        'state': 'none' if track.bare else 'helmet' if track.safe else 'unsure', 'case': track.case,
    }
