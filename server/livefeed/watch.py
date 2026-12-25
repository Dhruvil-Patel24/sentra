"""
Road cameras. The server opens each camera address itself and keeps watching, also when no page is open.

Every camera has a small thread that holds only its newest picture. One more thread looks at these pictures in turn.
So a slow computer gets fewer frames from each camera, but the picture is never minutes behind.
"""
import base64
import logging
import threading
import time
from collections import deque

import cv2

from common import db
from livedetection.stream import Stream

log = logging.getLogger('sentra')

OFFLINE_AFTER = 10  # seconds without a picture
TRY_AGAIN = 5
WIDEST = 1280       # of the picture that is sent to the browser

_eyes = {}
_news = threading.Condition()
_changed = threading.Event()


class Eye(threading.Thread):
    """Reads one camera."""

    def __init__(self, camera):
        super().__init__(daemon=True, name=f"camera {camera['camera_id']}")
        self.id, self.url = camera['camera_id'], camera['url']
        self.stream = Stream(camera['name'] + (f", {camera['place']}" if camera['place'] else ''), self.id)
        self.stopped = threading.Event()
        # The numbers go on from the clock, so a page that is still open after a restart gets the next picture at once
        self.number = self.looked = int(time.time() * 100)
        self.picture, self.last = None, None
        self.result = None  # (number, picture, what the detector saw)
        self.speed = deque(maxlen=20)
        self.start()

    @property
    def on(self):
        return self.last is not None and time.monotonic() - self.last < OFFLINE_AFTER

    def run(self):
        noted = 0
        while not self.stopped.is_set():
            source = cv2.VideoCapture(self.url, cv2.CAP_FFMPEG,
                                      [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 8000, cv2.CAP_PROP_READ_TIMEOUT_MSEC, 8000])
            # A recorded video would rush by as fast as it can be read, so it is slowed down to its own speed
            recorded = source.get(cv2.CAP_PROP_FRAME_COUNT) > 0
            pause = 1 / (source.get(cv2.CAP_PROP_FPS) or 25) if recorded else 0
            while not self.stopped.is_set():
                began = time.monotonic()
                fine, picture = source.read()
                if not fine:
                    break
                self.picture, self.last = picture, time.monotonic()
                self.number += 1
                if self.last - noted > 60:
                    noted = self.last
                    self.note()
                if pause:
                    self.stopped.wait(max(0, pause - (time.monotonic() - began)))
            source.release()
            if self.last and self.last > noted:
                noted = self.last
                self.note()
            self.stopped.wait(TRY_AGAIN)

    def note(self):
        try:
            db.cameras.update_one({'camera_id': self.id}, {'$set': {'last_seen': db.now()}})
        except Exception:
            log.warning('The time of the last picture was not saved')

    def look(self):
        self.looked, picture = self.number, self.picture
        self.result = (self.looked, picture, self.stream.look(picture))
        self.speed.append(time.monotonic())


def work():
    """Starts and stops the cameras as they are added or removed, and looks at their pictures in turn."""
    checked = 0
    while True:
        try:
            if _changed.is_set() or time.monotonic() - checked > 15:
                _changed.clear()
                checked = time.monotonic()
                keep_up()
            fresh = [eye for eye in list(_eyes.values()) if eye.number > eye.looked]
            for eye in fresh:
                eye.look()
                with _news:
                    _news.notify_all()
            if not fresh:
                time.sleep(0.02)
        except Exception as error:
            log.warning('The cameras pause for a moment: %s', str(error).split(',')[0])
            time.sleep(5)


def keep_up():
    wanted = {c['camera_id']: c for c in db.cameras.find()}
    for number in set(_eyes) - set(wanted):
        eye = _eyes.pop(number)
        eye.stopped.set()
        eye.stream.close()
    for number in set(wanted) - set(_eyes):
        _eyes[number] = Eye(wanted[number])


def start():
    threading.Thread(target=work, daemon=True, name='cameras').start()


def changed():
    _changed.set()


# ---------- For the pages ----------

def speed_of(eye):
    times = [t for t in eye.speed if time.monotonic() - t < 5]
    return round((len(times) - 1) / (times[-1] - times[0]), 1) if len(times) > 2 and times[-1] > times[0] else 0


def cameras():
    rows = []
    for row in db.cameras.find().sort('created_at', 1):
        eye = _eyes.get(row['camera_id'])
        on = bool(eye and eye.on)
        rows.append({'id': row['camera_id'], 'name': row['name'], 'place': row['place'], 'on': on,
                     'last_seen': row.get('last_seen'), 'speed': speed_of(eye) if on else 0})
    return rows


def newest(number, after):
    """The next picture after the one the page already has. Waits a moment for it, returns None when there is none."""
    eye = _eyes.get(number)
    if not eye:
        return None
    ends = time.monotonic() + 2
    with _news:
        while (not eye.result or eye.result[0] <= after) and time.monotonic() < ends:
            _news.wait(0.25)
    if not eye.result or eye.result[0] <= after or not eye.on:
        return None
    number, picture, seen = eye.result
    if picture.shape[1] > WIDEST:
        scale = WIDEST / picture.shape[1]
        picture = cv2.resize(picture, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    jpg = cv2.imencode('.jpg', picture, [cv2.IMWRITE_JPEG_QUALITY, 78])[1]
    return {**seen, 'number': number, 'speed': speed_of(eye),
            'picture': 'data:image/jpeg;base64,' + base64.b64encode(jpg).decode()}
