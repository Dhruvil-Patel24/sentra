"""
The life of a case, in one place, so that the admin and citizen apps always show the same facts.

    waiting ──► unpaid ──► paid
       │          │  ▲
       ▼          ▼  │ dispute not accepted
    rejected   disputed ──► cancelled

'overdue' is not stored. It is 'unpaid' after the due date.
"""
from datetime import timedelta

from pymongo import ReturnDocument

from . import db, fines, media
from .web import Problem

SHOWN_TO_OWNER = ['unpaid', 'paid', 'disputed', 'cancelled']
UNDO_SECONDS = 60
REMINDED = 'Reminder sent to the owner'


def line(text):
    return {'at': db.now(), 'text': text}


def status_of(challan):
    late = challan['status'] == 'unpaid' and challan.get('due_at') and db.now() > challan['due_at']
    return 'overdue' if late else challan['status']


def get(violation_id):
    challan = db.violations.find_one({'violation_id': violation_id})
    if not challan:
        raise Problem('There is no challan with this number.', 404, 'not_found')
    return challan


def move(violation_id, allowed, text, unset=(), **fields):
    """
    Gives a case a new state, but only if it is still in one of the allowed states.
    The check and the change are one step in the database, so two clicks can never both win.
    """
    change = {'$set': {**fields, 'updated_at': db.now()}, '$push': {'log': line(text)}}
    if unset:
        change['$unset'] = {name: '' for name in unset}
    challan = db.violations.find_one_and_update({'violation_id': violation_id, 'status': {'$in': allowed}}, change,
                                                return_document=ReturnDocument.AFTER)
    if not challan:
        get(violation_id)
        raise Problem('This case has changed in the meantime. Reload the page.', 409, 'changed')
    return challan


# ---------- Owners ----------

def owners_of(plates):
    """{plate: {name, user_id, vehicle_type}} for the confirmed vehicles among these plates."""
    plates = [p for p in set(plates) if p]
    cars = list(db.vehicles.find({'plate_number': {'$in': plates}, 'confirmed_at': {'$ne': None}}))
    names = {u['user_id']: u.get('name', '')
             for u in db.users.find({'user_id': {'$in': [c.get('owner_id') for c in cars]}})}
    return {c['plate_number']: {'user_id': c['owner_id'], 'name': names[c['owner_id']],
                                'vehicle_type': c.get('vehicle_type') or 'Vehicle'}
            for c in cars if c.get('owner_id') in names}


def plates_of(user_id):
    """Only confirmed vehicles count. Otherwise anybody could add a plate and look at its photos."""
    return [c['plate_number'] for c in db.vehicles.find({'owner_id': user_id, 'confirmed_at': {'$ne': None}})]


def get_own(violation_id, user_id):
    challan = db.violations.find_one({'violation_id': violation_id, 'status': {'$in': SHOWN_TO_OWNER},
                                      'plate_number': {'$in': plates_of(user_id)}})
    if not challan:
        raise Problem('You have no challan with this number.', 404, 'not_found')
    return challan


def notify(user_id, text, **about):
    db.notifications.insert_one({'user_id': user_id, 'text': text, 'about': about, 'created_at': db.now(),
                                 'read_at': None})


def notify_owner(challan, text):
    """Returns False when the vehicle is not registered, so nobody can be told."""
    owner = owners_of([challan.get('plate_number')]).get(challan.get('plate_number'))
    if owner:
        notify(owner['user_id'], text, violation_id=challan['violation_id'])
    return bool(owner)


# ---------- What the apps get to see ----------

def present(challan):
    photo = challan.get('photo') or {}
    return {
        'id': challan['violation_id'],
        'plate': challan.get('plate_number') or '',
        'offences': challan.get('offences', []),
        'title': fines.title(challan.get('offences', [])),
        'status': status_of(challan),
        'seen_at': challan['created_at'],
        'place': challan.get('place') or 'Place not known',
        'due_at': challan.get('due_at'),
        'paid_at': challan.get('paid_at'),
        'paid_how': challan.get('paid_how'),
        'amounts': fines.amounts(challan, db.now()),
        'photo': {
            'frame': media.address(photo.get('frame')),
            'head': media.address(photo.get('head')),
            'plate': media.address(photo.get('plate')),
            'size': photo.get('size'),
            'boxes': photo.get('boxes', []),
        } if photo else None,
    }


def present_to_officer(challan, owner=None):
    return {
        **present(challan),
        'owner': {'name': owner['name'], 'vehicle_type': owner['vehicle_type']} if owner else None,
        'confidence': challan.get('confidence'),
        'agree': challan.get('agree'),
        'frames': challan.get('frames'),
        'log': challan.get('log', []),
    }


# ---------- Officer decisions ----------

def approve(violation_id, plate, offences, officer):
    seen = get(violation_id)
    challan = move(violation_id, ['waiting'], 'Approved by officer and issued', status='unpaid', plate_number=plate,
                   offences=offences, fine_amount=fines.fine_for(offences), issued_at=db.now(),
                   due_at=fines.due_from(db.now()), decided_by=officer['username'],
                   seen_as={k: seen.get(k) for k in ('plate_number', 'offences')})
    words = fines.title(offences)
    challan['owner_told'] = notify_owner(challan, f'New challan {violation_id}: {words[0].lower() + words[1:]}.')
    return challan


def reject(violation_id, reason, officer):
    return move(violation_id, ['waiting'], f'Rejected by officer: {reason[0].lower() + reason[1:]}', status='rejected',
                reject_reason=reason, decided_by=officer['username'])


def undo(violation_id):
    """Takes back the last approve or reject, for one minute and only while nothing else has happened."""
    challan = get(violation_id)
    last = challan['log'][-1]['text'] if challan.get('log') else ''
    if challan['status'] not in ('unpaid', 'rejected') or not last.startswith(('Approved', 'Rejected')):
        raise Problem('This can’t be undone any more.', 409, 'changed')
    if db.now() - challan['updated_at'] > timedelta(seconds=UNDO_SECONDS):
        raise Problem('This can only be undone within a minute.', 409, 'too_late')
    db.notifications.delete_many({'about.violation_id': violation_id})
    return move(violation_id, [challan['status']], 'Decision taken back', status='waiting',
                unset=('issued_at', 'due_at', 'fine_amount', 'decided_by', 'reject_reason', 'seen_as'),
                **challan.get('seen_as', {}))


def cancel(violation_id):
    challan = move(violation_id, ['unpaid'], 'Cancelled by officer', status='cancelled')
    notify_owner(challan, f'Challan {violation_id} is cancelled. Nothing is due.')
    return challan


def remind(violation_id):
    challan = get(violation_id)
    if challan['status'] != 'unpaid':
        raise Problem('Only an unpaid challan can get a reminder.', 409, 'changed')
    if any(row['text'] == REMINDED and db.now() - row['at'] < timedelta(days=1) for row in challan.get('log', [])):
        raise Problem('A reminder was already sent today.', 409, 'too_soon')
    total = fines.amounts(challan, db.now())['total']
    if not notify_owner(challan, f'Reminder: ₹{total:,} is due for challan {violation_id}.'):
        raise Problem('The vehicle is not registered in Sentra, so nobody can be reminded.', 409, 'no_owner')
    return move(violation_id, ['unpaid'], REMINDED)


# ---------- Citizen actions ----------

def pay(challan, user_id, how):
    """A demo payment: no money moves. It is written down like a real one."""
    amounts = fines.amounts(challan, db.now())
    paid = move(challan['violation_id'], ['unpaid'], f'Paid by {how}', status='paid', paid_at=db.now(), paid_how=how)
    db.payments.insert_one({'payment_id': f"PAY-{db.next_number('payment', 1001)}", 'user_id': user_id,
                            'violation_id': challan['violation_id'], **amounts, 'method': how, 'demo': True,
                            'created_at': paid['paid_at']})
    return paid
