"""Vehicles, their owners and their papers, as an officer sees them."""
import re

from common import challans, db, plates
from common.papers import PAPERS, papers_of
from common.web import Problem, api, body, text

MOST = 50


def present(cars):
    papers = papers_of([c['vehicle_id'] for c in cars])
    names = {u['user_id']: u.get('name', '')
             for u in db.users.find({'user_id': {'$in': [c.get('owner_id') for c in cars]}})}
    return [{'vehicle_id': c['vehicle_id'], 'plate': c.get('plate_number') or '',
             'vehicle_type': c.get('vehicle_type') or 'Vehicle', 'owner': names.get(c.get('owner_id'), ''),
             'confirmed': bool(c.get('confirmed_at')), 'papers': papers[c['vehicle_id']]} for c in cars]


@api('GET', who='officer')
def search(request):
    """By number plate or owner. An empty result is a real answer: nothing is ever made up here."""
    words, plate = text(request.GET, 'q'), plates.clean(text(request.GET, 'q'))
    query = {}
    if words:
        people = db.users.find({'name': {'$regex': re.escape(words), '$options': 'i'}}).limit(200)
        query = {'$or': [{'owner_id': {'$in': [u['user_id'] for u in people]}}]}
        if plate:
            query['$or'].append({'plate_number': {'$regex': plate}})
    cars = list(db.vehicles.find(query).sort('created_at', -1).limit(MOST))
    return {'vehicles': present(cars), 'total': db.vehicles.count_documents(query)}


@api('GET', who='officer')
def vehicle(request, plate):
    car = db.vehicles.find_one({'plate_number': plates.clean(plate)})
    if not car:
        raise Problem('There is no record for this number plate.', 404, 'not_found')
    rows = list(db.violations.find({'plate_number': car['plate_number'],
                                    'status': {'$in': challans.SHOWN_TO_OWNER}}).sort('created_at', -1).limit(100))
    return {**present([car])[0], 'challans': [challans.present_to_officer(c) for c in rows]}


# ---------- Checking papers ----------

@api('GET', who='officer')
def waiting(request):
    """Papers that citizens sent, the oldest first."""
    rows = list(db.documents.find({'state': 'sent', 'kind': {'$in': list(PAPERS)}}).sort('sent_at', 1).limit(MOST))
    cars = {c['vehicle_id']: c for c in present(list(db.vehicles.find(
        {'vehicle_id': {'$in': [r['vehicle_id'] for r in rows]}})))}
    return {'papers': [{'kind': r['kind'], 'name': PAPERS[r['kind']], 'sent_at': r['sent_at'],
                        **{k: cars[r['vehicle_id']][k] for k in ('vehicle_id', 'plate', 'vehicle_type', 'owner',
                                                                 'confirmed')},
                        **{k: cars[r['vehicle_id']]['papers'][r['kind']][k] for k in ('expires_at', 'file')}}
                       for r in rows if r['vehicle_id'] in cars]}


@api('POST', who='officer')
def check(request):
    """Accepting the RC also confirms the vehicle. From then on the owner sees its challans."""
    data = body(request)
    vehicle_id, kind, ok = text(data, 'vehicle_id'), text(data, 'kind'), data.get('ok')
    reason = text(data, 'reason', 300)
    if not isinstance(ok, bool) or kind not in PAPERS:
        raise Problem('Say which paper it is and whether it is accepted.')
    if not ok and len(reason) < 5:
        raise Problem('Write what is wrong with the paper. The owner sees it.', field='reason')
    done = db.documents.find_one_and_update({'vehicle_id': vehicle_id, 'kind': kind, 'state': 'sent'}, {'$set': {
        'state': 'checked' if ok else 'refused', 'reason': '' if ok else reason,
        'checked_by': request.person['username'], 'checked_at': db.now()}})
    if done and not ok and done.get('before'):  # the paper that was accepted earlier counts again
        db.documents.update_one({'_id': done['_id'], 'state': 'refused'},
                                {'$set': {**done['before'], 'state': 'checked', 'reason': '', 'before': None}})
    if not done:
        raise Problem('This paper is already checked. Reload the page.', 409, 'changed')
    if ok and kind == 'rc':
        db.vehicles.update_one({'vehicle_id': vehicle_id, 'confirmed_at': None}, {'$set': {'confirmed_at': db.now()}})

    car = db.vehicles.find_one({'vehicle_id': vehicle_id})
    if car:
        plate = plates.pretty(car.get('plate_number'))
        challans.notify(car['owner_id'], f'Your {PAPERS[kind]} paper for {plate} is accepted.' if ok else
                        f'Your {PAPERS[kind]} paper for {plate} was not accepted: {reason}', vehicle_id=vehicle_id)
    return {'state': 'checked' if ok else 'refused'}


@api('POST', who='officer')
def send_notice(request):
    """Asks the owner for a new paper."""
    data = body(request)
    kind, car = text(data, 'kind'), db.vehicles.find_one({'vehicle_id': text(data, 'vehicle_id')})
    if not car or kind not in PAPERS:
        raise Problem('Choose a vehicle and a paper.', 404, 'not_found')
    words = f'Please upload the {PAPERS[kind]} paper for {plates.pretty(car.get("plate_number"))}.'
    if db.notifications.find_one({'user_id': car['owner_id'], 'text': words, 'read_at': None}):
        raise Problem('The owner was already asked and has not read it yet.', 409, 'too_soon')
    challans.notify(car['owner_id'], words, vehicle_id=car['vehicle_id'])
    return {'sent': True}
