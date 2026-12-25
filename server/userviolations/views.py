"""A citizen's own challans: the list, one challan with its photo, and paying it."""
from common import challans, db
from common.web import Problem, api, body, text

WAYS_TO_PAY = ('UPI', 'Debit or credit card', 'Net banking')


def present(challan, disputes):
    dispute = disputes.get(challan['violation_id'])
    return {
        **challans.present(challan),
        'is_new': challan['status'] == 'unpaid' and not challan.get('opened_at'),
        'dispute': {'id': dispute['appeal_id'], 'reason': dispute['reason'], 'status': dispute['status'],
                    'reply': dispute.get('reply', '')} if dispute else None,
    }


def disputes_about(rows):
    found = db.appeals.find({'violation_id': {'$in': [c['violation_id'] for c in rows]}})
    return {d['violation_id']: d for d in found}


@api('GET', who='citizen')
def history(request, user_id):
    rows = list(db.violations.find({'plate_number': {'$in': challans.plates_of(user_id)},
                                    'status': {'$in': challans.SHOWN_TO_OWNER}}).sort('created_at', -1).limit(200))
    disputes = disputes_about(rows)
    return {'challans': [present(c, disputes) for c in rows]}


@api('GET', who='citizen')
def details(request, user_id, violation_id):
    challan = challans.get_own(violation_id, user_id)
    if not challan.get('opened_at'):
        db.violations.update_one({'violation_id': violation_id}, {'$set': {'opened_at': db.now()}})
    db.notifications.update_many({'user_id': user_id, 'about.violation_id': violation_id, 'read_at': None},
                                 {'$set': {'read_at': db.now()}})
    return {**present(challan, disputes_about([challan])), 'is_new': False}


@api('POST', who='citizen')
def pay(request, user_id):
    data = body(request)
    challan = challans.get_own(text(data, 'violation_id'), user_id)
    how = text(data, 'method')
    if how not in WAYS_TO_PAY:
        raise Problem('Choose how you want to pay.')
    if challan['status'] == 'paid':
        raise Problem('This challan is already paid.', 409, 'paid')
    if challan['status'] == 'disputed':
        raise Problem('An officer is looking at your dispute. You don’t have to pay while it is open.', 409, 'on_hold')
    paid = challans.pay(challan, user_id, how)
    return present(paid, disputes_about([paid]))
