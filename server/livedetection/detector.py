"""
What is in one picture: two-wheelers, the heads on them and their number plates.

With a trained helmet model that model finds everything. For what it has not learned, two ready-made models help out:
YOLOv8n knows people and motorcycles, YuNet knows faces. A face says nothing about a helmet, so it never makes a case.
"""
import os
import re
import threading
import time

from django.conf import settings

from common import faces

from . import versions

os.environ.setdefault('YOLO_OFFLINE', 'true')       # no usage reports and no surprise downloads
os.environ.setdefault('YOLO_AUTOINSTALL', 'false')

SURE = versions.LOWEST  # below this a head is 'not sure'
WEAKEST = 0.3  # weaker boxes are not reported at all
SIZE = 640

# Photo sets use different words for the same thing
KINDS = {'rider': 'rider', 'helmet': 'helmet', 'with_helmet': 'helmet', 'no_helmet': 'no_helmet',
         'without_helmet': 'no_helmet', 'plate': 'plate', 'number_plate': 'plate',
         'person': 'person', 'motorcycle': 'motorcycle'}
STATES = {'helmet': 'helmet', 'no_helmet': 'none', 'face': 'face'}

# PyTorch uses every core for one picture already. Two at the same time would only be slower.
_one_at_a_time = threading.Lock()
_loaded = {}


def kind_of(name):
    return KINDS.get(re.sub(r'[^a-z]+', '_', name.lower()))


def _load(file):
    if file not in _loaded:
        from ultralytics import YOLO  # takes seconds, so not before the first picture
        _loaded[file] = YOLO(settings.WEIGHTS_DIR / file)
    return _loaded[file]


def reload():
    """After another model was chosen or trained."""
    with _one_at_a_time:
        _loaded.clear()


def current():
    """The card of the helmet model in use, or None while nothing is trained."""
    card, until = _loaded.get('card', (None, 0))
    if time.monotonic() >= until:  # a model that was trained or copied here a moment ago is found without a restart
        card = versions.in_use()
        _loaded['card'] = card, time.monotonic() + 5
    return card


def _run(model, picture, **more):
    result = model.predict(picture, imgsz=SIZE, conf=WEAKEST, iou=0.5, agnostic_nms=True, verbose=False, **more)[0]
    boxes = result.boxes
    return [(kind_of(result.names[int(c)]), [round(v, 1) for v in box], round(conf, 3))
            for box, conf, c in zip(boxes.xyxy.tolist(), boxes.conf.tolist(), boxes.cls.tolist())]


def look(picture):
    """
    Takes a BGR picture and returns
    {'riders': [{'box', 'conf', 'heads': [{'box', 'conf', 'state'}], 'plate': {'box', 'conf'} or None}],
     'people': heads that are not on a two-wheeler, 'card': the model that was used or None}
    """
    with _one_at_a_time:
        card = current()
        found, known = [], set()
        if card:
            model = _load(f"{card['name']}.pt")
            known = {kind_of(name) for name in model.names.values()}
            found = _run(model, picture)
        if 'rider' not in known:
            found += riders_from(_run(_load('yolov8n.pt'), picture, classes=[0, 3]))
    if not known & {'helmet', 'no_helmet'}:
        found += [('face', [round(float(v), 1) for v in (f[0], f[1], f[0] + f[2], f[1] + f[3])], round(float(f[-1]), 3))
                  for f in faces.find(picture)]
    riders, people = group(found)
    return {'riders': riders, 'people': people, 'card': card}


# ---------- Who belongs to which two-wheeler ----------

def middle(box):
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


def area(box):
    return max(0, box[2] - box[0]) * max(0, box[3] - box[1])


def shared(a, b):
    return area([max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])])


def sits_on(person, bike):
    """Above the two-wheeler, reaching down onto it, and not just standing next to it."""
    wide, high = bike[2] - bike[0], bike[3] - bike[1]
    return (bike[0] - 0.1 * wide <= middle(person)[0] <= bike[2] + 0.1 * wide
            and person[1] < bike[1] + 0.3 * high and person[3] > bike[1] + 0.25 * high
            and shared(person, bike) > 0.15 * area(person))


def riders_from(found):
    """People and motorcycles from the ready-made model, joined to one box for each two-wheeler with somebody on it."""
    people = [(box, conf) for kind, box, conf in found if kind == 'person']
    riders = []
    for kind, bike, conf in found:
        on_it = [box for box, _ in people if sits_on(box, bike)] if kind == 'motorcycle' else []
        if on_it:
            corners = list(zip(bike, *on_it))
            riders.append(('rider', [min(corners[0]), min(corners[1]), max(corners[2]), max(corners[3])], conf))
    return riders


def group(found):
    """A head or a plate counts for the two-wheeler whose box it is in. Everybody else is left in peace."""
    riders = [{'box': box, 'conf': conf, 'heads': [], 'plate': None} for kind, box, conf in found if kind == 'rider']
    people = []

    def owner(box, highest, lowest, best):
        """The two-wheeler around this box, if the box is at the right height in it."""
        x, y = middle(box)
        fits = []
        for r in riders:
            x0, y0, x1, y1 = r['box']
            across, down = (x - x0) / (x1 - x0), (y - y0) / (y1 - y0)
            if 0 <= across <= 1 and highest <= down <= lowest:
                fits.append((abs(across - 0.5) + abs(down - best), id(r), r))
        return min(fits)[2] if fits else None

    for kind, box, conf in found:
        if kind in STATES:
            head = {'box': box, 'conf': conf, 'state': 'unsure' if conf < SURE and kind != 'face' else STATES[kind]}
            rider = owner(box, -0.05, 0.6, 0.1)
            (rider['heads'] if rider else people).append(head)
        elif kind == 'plate':
            rider = owner(box, 0.3, 1.05, 0.7)
            if rider and (not rider['plate'] or conf > rider['plate']['conf']):
                rider['plate'] = {'box': box, 'conf': conf}
    return riders, people
