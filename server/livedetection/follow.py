"""
Follows every rider from frame to frame and lets ten frames vote.

One frame can be wrong because of a shadow, a turn of the head or blur. A rider becomes a case only when at least
8 of the last 10 frames say the same.
"""
import time
from collections import deque

from .detector import area, middle, shared

FRAMES = 10
NEEDED = 8
GONE_AFTER = 1.5  # seconds without being seen


class PlateVotes:
    """What was read on one plate so far. Several frames vote here too, and a larger picture counts for more."""

    def __init__(self):
        self.votes, self.total, self.times, self.widest, self.busy = {}, 0, 0, 0, False

    def add(self, text, conf, width):
        self.times += 1
        self.total += width
        if text:
            self.votes[text] = self.votes.get(text, 0) + conf * width
        self.busy = False

    @property
    def text(self):
        return max(self.votes, key=self.votes.get, default='')

    @property
    def conf(self):
        return round(self.votes[self.text] / self.total, 3) if self.votes else 0

    @property
    def settled(self):
        return self.times >= 2 and self.conf >= 0.75

    @property
    def state(self):
        return 'read' if self.votes else 'reading' if self.busy else 'unreadable' if self.times else 'none'


class Track:
    def __init__(self, number, kind, seen, now):
        self.id = number
        self.kind = kind  # 'rider', or 'person' for a head that is not on a two-wheeler
        self.votes = deque(maxlen=FRAMES)
        self.threes = deque(maxlen=FRAMES)
        self.surest = deque(maxlen=FRAMES)
        self.plate = PlateVotes()
        self.best = None  # the clearest frame that shows the offence
        self.case = None  # number of the case, or 'known' when this vehicle was reported a moment ago
        self.patience = 15  # frames to wait for a readable plate before the case is opened without one
        self.first = seen['box']
        self.speed = (0, 0)
        self.at = now
        self.seen = seen

    @property
    def agree(self):
        return self.votes.count('none')

    @property
    def bare(self):
        return self.agree >= NEEDED

    @property
    def three(self):
        return sum(self.threes) >= NEEDED

    @property
    def safe(self):
        return self.votes.count('helmet') >= NEEDED and not self.three

    @property
    def judged(self):
        """Enough clear frames to count this rider in the statistics."""
        return self.kind == 'rider' and len(self.votes) - self.votes.count('unsure') >= FRAMES // 2

    def expected(self, now):
        """Where the box should be by now if the rider keeps going the same way."""
        gap = min(now - self.at, 0.5)
        dx, dy = self.speed[0] * gap, self.speed[1] * gap
        x0, y0, x1, y1 = self.seen['box']
        return [x0 + dx, y0 + dy, x1 + dx, y1 + dy]

    def update(self, seen, now):
        gap = now - self.at
        if gap > 0:
            (x, y), (x_new, y_new) = middle(self.seen['box']), middle(seen['box'])
            self.speed = ((x_new - x) / gap, (y_new - y) / gap)
        self.seen, self.at = seen, now


def fit(expected, box):
    """How well a new box continues a track: the overlap, plus closeness for slow cameras with big jumps."""
    joint = shared(expected, box)
    overlap = joint / (area(expected) + area(box) - joint or 1)
    size = ((area(expected) ** 0.5) + (area(box) ** 0.5)) / 2 or 1
    (x, y), (x_new, y_new) = middle(expected), middle(box)
    away = ((x - x_new) ** 2 + (y - y_new) ** 2) ** 0.5 / size
    alike = 0.4 < (area(box) or 1) / (area(expected) or 1) < 2.5
    return overlap + max(0, 1 - away) if alike and (overlap > 0.15 or away < 0.6) else 0


class Follower:
    def __init__(self):
        self.tracks = []
        self.next = 1

    def update(self, riders, people, sure, now=None):
        """Returns (tracks seen in this frame, tracks that have left)."""
        now = time.monotonic() if now is None else now
        new = [('rider', r) for r in riders] + [('person', {'box': h['box'], 'conf': h['conf'], 'heads': [h],
                                                            'plate': None}) for h in people]
        pairs = sorted(((fit(t.expected(now), seen['box']), i, j) for i, t in enumerate(self.tracks)
                        for j, (kind, seen) in enumerate(new) if kind == t.kind), reverse=True)
        matched, taken = {}, set()
        for score, i, j in pairs:
            if score > 0 and i not in taken and j not in matched:
                matched[j] = self.tracks[i]
                taken.add(i)

        here = []
        for j, (kind, seen) in enumerate(new):
            track = matched.get(j)
            if track:
                track.update(seen, now)
            else:
                track = Track(self.next, kind, seen, now)
                self.next += 1
                self.tracks.append(track)
            track.votes.append(vote(seen['heads'], sure))
            track.threes.append(sum(h['state'] in ('none', 'helmet') for h in seen['heads']) >= 3)
            track.surest.append(max((h['conf'] for h in seen['heads'] if h['state'] == 'none'), default=0))
            here.append(track)

        gone = [t for t in self.tracks if now - t.at > GONE_AFTER]
        self.tracks = [t for t in self.tracks if now - t.at <= GONE_AFTER]
        return here, gone


def vote(heads, sure):
    """What one frame says about a rider and everybody behind them."""
    if any(h['state'] == 'none' and h['conf'] >= sure for h in heads):
        return 'none'
    if heads and all(h['state'] == 'helmet' for h in heads):
        return 'helmet'
    return 'unsure'
