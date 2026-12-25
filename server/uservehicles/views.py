"""
A citizen's vehicles and their papers.

A new vehicle is only a claim. An officer confirms it by checking the RC paper (documents/views.py), and only then
do its challans show up. Otherwise anybody could add a stranger's plate and look at the photos.
"""
import secrets
from datetime import date, datetime, timezone

from django.utils.timezone import localdate
from pymongo.errors import DuplicateKeyError

from common import db, media, plates
from common.papers import PAPERS, overdue_on, papers_of
from common.web import Problem, api, body, text

TYPES = ('Scooter', 'Motorcycle', 'Car')


@api('GET', who='citizen')
def own_list(request, user_id):
    cars = list(db.vehicles.find({'owner_id': user_id}).sort('created_at', 1))
    papers = papers_of([c['vehicle_id'] for c in cars])
    return {'vehicles': [{
        'vehicle_id': car['vehicle_id'], 'plate': car.get('plate_number', ''),
        'vehicle_type': car.get('vehicle_type') or 'Vehicle', 'confirmed': bool(car.get('confirmed_at')),
        'papers': papers[car['vehicle_id']],
        'overdue': overdue_on(car.get('plate_number')) if car.get('confirmed_at') else None,
    } for car in cars]}


@api('POST', who='citizen')
def add(request, user_id):
    data = body(request)
    plate, kind = plates.clean(text(data, 'plate')), text(data, 'vehicle_type')
    if not plates.is_valid(plate):
        raise Problem('Write it as on the plate, for example GJ 01 AB 1234 or 22 BH 1234 AA.', field='plate')
    if kind not in TYPES:
        raise Problem('Choose the type of vehicle.', field='vehicle_type')

    known = db.vehicles.find_one({'plate_number': plate})
    if known and known.get('owner_id') == user_id:
        raise Problem('This vehicle is already on your list.', 409, 'taken', field='plate')
    if known:
        waiting = db.documents.find_one({'vehicle_id': known['vehicle_id'], 'kind': 'rc', 'state': 'sent'})
        if known.get('confirmed_at') or waiting:
            raise Problem('This vehicle is already registered.', 409, 'taken', field='plate')
        db.vehicles.delete_one({'_id': known['_id'], 'confirmed_at': None})  # somebody's claim without any proof
    car = {'vehicle_id': f'VEH-{secrets.token_hex(4).upper()}', 'owner_id': user_id, 'plate_number': plate,
           'vehicle_type': kind, 'confirmed_at': None, 'created_at': db.now()}
    try:
        db.vehicles.insert_one(car)
    except DuplicateKeyError:
        raise Problem('This vehicle is already registered.', 409, 'taken', field='plate')
    return {'vehicle_id': car['vehicle_id'], 'plate': plate}


@api('POST', who='citizen')
def upload_document(request, user_id):
    kind = text(request.POST, 'kind')
    car = db.vehicles.find_one({'vehicle_id': text(request.POST, 'vehicle_id'), 'owner_id': user_id})
    if not car or kind not in PAPERS:
        raise Problem('Choose one of your vehicles and a paper.', 404, 'not_found')
    try:
        ends = date.fromisoformat(text(request.POST, 'expires_at'))
    except ValueError:
        raise Problem('Enter the date until which the paper is valid.', field='expires_at')
    if ends < localdate():
        raise Problem('This paper has already ended. Upload the new one.', field='expires_at')
    # Whoever has not proved that the vehicle is theirs is told nothing about its challans
    due = overdue_on(car.get('plate_number')) if kind == 'puc' and car.get('confirmed_at') else None
    if due:
        raise Problem(f'Pay the overdue challan first. ₹{due["total"]:,} is due for this vehicle.', 409, 'overdue')

    file = media.save_paper(media.read_upload(request), 'papers')
    which = {'vehicle_id': car['vehicle_id'], 'kind': kind}
    old = db.documents.find_one(which) or {}
    # The accepted paper is kept until the new one is accepted too
    before = {k: old.get(k) for k in ('file', 'expires_at')} if old.get('state') == 'checked' else old.get('before')
    db.documents.update_one(
        which,
        {'$set': {'state': 'sent', 'file': file, 'sent_at': db.now(), 'reason': '', 'before': before,
                  # the end of that day in India
                  'expires_at': datetime(ends.year, ends.month, ends.day, 18, 29, tzinfo=timezone.utc)}}, upsert=True)
    return {'kind': kind, 'state': 'sent'}
