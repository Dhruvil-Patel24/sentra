"""
Reads the text on a number plate.

The detector has already found the plate. Two small models from PaddleOCR do the rest, and OpenCV runs both: the first
finds the lines of text, tilted or not, and the second reads one line. common/plates.py then finds the plate that was
meant. All of it happens in the background, one plate after another, so the video never waits for it.
"""
import logging
import queue
import threading
from functools import lru_cache

import cv2
import numpy as np
from django.conf import settings

from common import plates

log = logging.getLogger('sentra')
FINDER = 'PP-OCRv6_det_small.onnx'
READER = 'PP-OCRv6_rec_small.onnx'
AROUND = 0.15  # space to leave around a plate. It helps to find the lines.
SIZES = ((320, 160), (224, 112))  # each plate is read twice. The same answer in both sizes is most likely right.
FRAME = 24     # pixels added on each side for the finder
FIRST = 33     # column of the digit 0 in what the reader returns. Then come 1 to 9, A to Z and a to z.

_waiting = queue.Queue(maxsize=20)
_one_at_a_time = threading.Lock()
_starting = threading.Lock()
_state = {'thread': None}


def ready():
    return all((settings.WEIGHTS_DIR / name).is_file() for name in (FINDER, READER))


@lru_cache(maxsize=2)
def _net(name):
    return cv2.dnn.readNetFromONNX(str(settings.WEIGHTS_DIR / name))


def _run(name, picture):
    net = _net(name)
    net.setInput(((picture.astype(np.float32) / 255 - 0.5) / 0.5).transpose(2, 0, 1)[None])
    return net.forward()


def read(crop):
    """(plate, how sure) for a BGR picture of one plate. ('', 0.0) when nothing in it fits an Indian plate."""
    if crop.shape[0] < 8 or crop.shape[1] < 24:
        return '', 0.0
    low, high = np.percentile(crop, (1, 99))  # plates in the shade get the full range from black to white
    crop = np.clip((crop - low) * (255 / max(high - low, 1)), 0, 255).astype(np.uint8)
    votes = {}
    with _one_at_a_time:
        for size in SIZES:
            seen = [sign for line in _lines(crop, *size) for sign in _signs(line)]
            plate, sure = plates.best_fit(seen)
            votes[plate] = votes.get(plate, 0) + sure
    plate = max(votes, key=votes.get)
    return plate, round(votes[plate] / len(SIZES), 3)


# ---------- Finding the lines ----------

def _lines(crop, wide, high):
    """The lines of text as straight pictures, 48 pixels high, in reading order."""
    scale = min(wide / crop.shape[1], high / crop.shape[0])
    small = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA)
    right, down = (-(side + 2 * FRAME) % 32 for side in (small.shape[1], small.shape[0]))  # the model wants 32, 64, ...
    heat = _run(FINDER, cv2.copyMakeBorder(small, FRAME, FRAME + down, FRAME, FRAME + right,
                                           cv2.BORDER_REPLICATE))[0, 0]
    mask = cv2.dilate((heat > 0.3).astype(np.uint8), np.ones((2, 2), np.uint8))
    found = []
    for outline in cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)[0]:
        middle, (long, tall), turn = cv2.minAreaRect(outline)
        inside = cv2.drawContours(np.zeros_like(mask), [outline], -1, 1, -1) > 0
        if min(long, tall) < 4 or heat[inside].mean() < 0.4:
            continue
        if long < tall:
            long, tall, turn = tall, long, turn - 90
        turn = (turn + 90) % 180 - 90
        if abs(turn) > 50:
            continue
        more = 1.6 * long * tall / (long + tall)  # the model marks only the core of a line
        found.append({'middle': np.array(middle), 'long': long + more, 'tall': tall + more, 'turn': np.deg2rad(turn)})
    if not found:
        return []

    # Rows are counted across the tilt of the longest line, or a tilted plate would be read in the wrong order
    tilt = max(found, key=lambda line: line['long'])['turn']
    for line in found:
        x, y = line['middle']
        line['x'], line['y'] = x * np.cos(tilt) + y * np.sin(tilt), y * np.cos(tilt) - x * np.sin(tilt)
    found.sort(key=lambda line: line['y'])
    row, first = 0, found[0]
    for line in found:
        if line['y'] - first['y'] > 0.5 * min(line['tall'], first['tall']):
            row, first = row + 1, line
        line['row'] = row
    found.sort(key=lambda line: (line['row'], line['x']))
    return [_straight(crop, line, scale) for line in found]


def _straight(crop, line, scale):
    along = np.array([np.cos(line['turn']), np.sin(line['turn'])]) * line['long'] / 2
    down = np.array([-np.sin(line['turn']), np.cos(line['turn'])]) * line['tall'] / 2
    middle, wide = line['middle'], max(24, round(48 * line['long'] / line['tall']))
    corners = np.float32([middle - along - down, middle + along - down, middle - along + down])
    turn = cv2.getAffineTransform((corners - FRAME) / np.float32(scale), np.float32([[0, 0], [wide, 0], [0, 48]]))
    return cv2.warpAffine(crop, turn, (wide, 48), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


# ---------- Reading a line ----------

def _signs(line):
    """For every sign in the line, the probabilities of 0 to 9 and A to Z. Dots and dashes are skipped."""
    spare = max(0, 320 - line.shape[1])
    chances = _run(READER, cv2.copyMakeBorder(line, 0, 0, 0, spare, cv2.BORDER_CONSTANT, value=(128, 128, 128)))[0]
    best = chances.argmax(1)
    signs, step = [], 0
    while step < len(best):
        end = step
        while end + 1 < len(best) and best[end + 1] == best[step]:  # one sign covers several steps
            end += 1
        if FIRST <= best[step] < FIRST + 62:
            row = chances[step + chances[step:end + 1, best[step]].argmax(), FIRST:FIRST + 62]
            signs.append(np.concatenate([row[:10], row[10:36] + row[36:]]))  # a small o is as good as a capital O
        step = end + 1
    return signs


# ---------- In the background ----------

def later(crop, done):
    """Reads the plate as soon as there is time, then calls done(plate, how sure). False when that is not possible."""
    if not ready():
        return False
    with _starting:
        if not _state['thread'] or not _state['thread'].is_alive():
            _state['thread'] = threading.Thread(target=_work, daemon=True, name='plate-reader')
            _state['thread'].start()
    try:
        _waiting.put_nowait((crop, done))
        return True
    except queue.Full:
        return False


def _work():
    while True:
        crop, done = _waiting.get()
        try:
            answer = read(crop)
        except Exception:
            log.exception('A number plate could not be read')
            answer = '', 0.0
        done(*answer)
