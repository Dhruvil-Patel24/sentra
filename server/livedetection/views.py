"""
The camera side of the admin app: live frames, a single photo, the cases that wait for an officer, and the model.

    POST frame/              one frame from the browser's camera, answered with every box on it
    POST photo/              the same for one uploaded photo. With send=1 it also becomes a case.
    GET  violations/         cases waiting for an officer
    POST process-violation/  approve, reject or undo
    GET  model/              is a model trained, how good is it, what is missing
    POST model/              choose a version, or how sure it has to be
    POST train-model/, POST stop-training/, GET training-status/
"""
import threading
import time

import cv2
import numpy as np

from common import challans, db, fines, media, plates
from common.web import Problem, api, body, text

from . import cases, detector, plate_reader, runs, training, versions
from .stream import Stream

REJECT_REASONS = ('A helmet is worn', 'The rider wears a turban, which the law allows', 'The plate can’t be read',
                  'Not a two-wheeler', 'The photo is not clear')
CAMERA_OFFENCES = ('no_helmet', 'triple_riding')
FORGET_AFTER = 30  # seconds without a frame until a browser camera counts as switched off

_streams = {}
_lock = threading.Lock()


def picture_from(data):
    picture = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR) if data else None
    if picture is None or min(picture.shape[:2]) < 32:
        raise Problem('This frame is not a picture.', code='not_a_picture')
    return picture


def stream_of(officer, name):
    """Each open camera page has its own stream, so two officers never mix up each other's riders."""
    now = time.monotonic()
    with _lock:
        old = [key for key, stream in _streams.items() if now - stream.used > FORGET_AFTER]
        closed = [_streams.pop(key) for key in old]
        stream = _streams.setdefault((officer, name), Stream('Webcam of an officer'))
        stream.used = now
    for one in closed:
        one.close()
    return stream


@api('POST', who='officer')
def frame(request):
    name = text(request.POST, 'camera', 40)
    if not name:
        raise Problem('Say which camera this is.')
    return stream_of(request.person['username'], name).look(picture_from(media.read_upload(request, 'frame')))


@api('POST', who='officer')
def photo(request):
    """One picture has no other frames to agree with it. That is why it only becomes a case if an officer sends it."""
    image = media.open_image(media.read_upload(request))
    image.thumbnail((1920, 1920))
    picture = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)
    seen = detector.look(picture)
    card, sent = seen['card'], []
    broken = [(r, offences) for r in seen['riders'] if (offences := offences_of(r))]
    if request.POST.get('send') == '1' and card:
        for rider, offences in broken:
            plate, sure = read_plate(picture, rider)
            confidence = max((h['conf'] for h in rider['heads'] if h['state'] == 'none'), default=0)
            number = cases.open_case(picture, rider, offences, confidence, 'Uploaded photo', None, plate, sure,
                                     None, card['name'])
            sent += [number] if number else []
    return {
        'size': [image.width, image.height],
        'riders': [present(picture, r) for r in seen['riders']],
        'people': seen['people'],
        'can_send': bool(card and broken),
        'sent': sent,
        'model': {'name': card['name'] if card else None},
    }


def read_plate(picture, rider):
    if not rider['plate'] or not plate_reader.ready():
        return '', 0
    return plate_reader.read(cases.cut(picture, [rider['plate']['box']], plate_reader.AROUND))


def present(picture, rider):
    """As in the live view, a plate is only read when there is an offence."""
    offences, plate = offences_of(rider), rider['plate']
    if plate:
        words, sure = read_plate(picture, rider) if offences else ('', 0)
        state = 'none' if not offences else 'read' if words else 'unreadable'
        plate = {'box': plate['box'], 'state': state, 'text': words, 'conf': sure}
    return {**rider, 'offences': offences, 'plate': plate}


def offences_of(rider):
    judged = [h['state'] for h in rider['heads'] if h['state'] in ('none', 'helmet')]
    return ['no_helmet'] * ('none' in judged) + ['triple_riding'] * (len(judged) >= 3)


# ---------- Cases that wait for an officer ----------

@api('GET', who='officer')
def violations(request):
    rows = list(db.violations.find({'status': 'waiting'}).sort('created_at', 1).limit(100))
    owners = challans.owners_of([c.get('plate_number') for c in rows])
    return {'cases': [challans.present_to_officer(c, owners.get(c.get('plate_number'))) for c in rows],
            'total': db.violations.count_documents({'status': 'waiting'}), 'reasons': REJECT_REASONS}


@api('POST', who='officer')
def process_violation(request):
    data = body(request)
    number, action = text(data, 'id'), text(data, 'action')
    if action == 'approve':
        plate, offences = plates.clean(text(data, 'plate')), data.get('offences')
        if not plates.is_valid(plate):
            raise Problem('This does not look like an Indian number plate, for example GJ 01 AB 1234.' if plate else
                          'Type the number plate, or reject the case.', field='plate')
        if not isinstance(offences, list) or not offences or any(o not in CAMERA_OFFENCES for o in offences):
            raise Problem('Choose at least one offence.', field='offences')
        challan = challans.approve(number, plate, [o for o in fines.RATES if o in offences], request.person)
        owner = challans.owners_of([plate]).get(plate)
        return {'id': number, 'status': 'unpaid', 'owner': owner['name'] if owner else None}
    if action == 'reject':
        reason = text(data, 'reason')
        if reason not in REJECT_REASONS:
            raise Problem('Choose why this case is wrong.', field='reason')
        challans.reject(number, reason, request.person)
        return {'id': number, 'status': 'rejected'}
    if action == 'undo':
        challans.undo(number)
        return {'id': number, 'status': 'waiting'}
    raise Problem('Choose approve, reject or undo.')


# ---------- The model ----------

@api('GET', 'POST', who='officer')
def model(request):
    if request.method == 'POST':
        data = body(request)
        if 'sure' in data:
            sure = data['sure']
            if isinstance(sure, bool) or not isinstance(sure, (int, float)) or not detector.SURE <= sure <= 0.95:
                raise Problem('Choose a level between 60% and 95%.')
            db.set_option('threshold', round(float(sure), 2))
        if 'version' in data:
            if data['version'] not in [card['name'] for card in versions.all_versions()]:
                raise Problem('This version is not installed.', 404, 'not_found')
            db.set_option('model', data['version'])
            detector.reload()
    card = versions.in_use()
    sure = versions.threshold(card)
    right, caught = versions.at(card, sure) if card else (None, None)
    return {
        'in_use': card, 'versions': versions.all_versions(), 'sure': sure, 'right': right, 'caught': caught,
        'goal': versions.GOAL, 'enough': versions.ENOUGH, 'opens_cases': versions.good_enough(card, sure),
        'photos': training.count(runs.photo_folder()), 'boxes_wanted': training.WANTED,
        'reads_plates': plate_reader.ready(), 'training': runs.status(),
    }


@api('POST', who='officer')
def train_model(request):
    return runs.start(body(request).get('rounds', 100))


@api('POST', who='officer')
def stop_training(request):
    return runs.stop()


@api('GET', who='officer')
def training_status(request):
    return runs.status() or {'state': 'none'}
