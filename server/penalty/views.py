"""The officer's list of challans: search, one challan in detail, reminder and cancelling."""
import re

from common import challans, db, plates
from common.web import Problem, api, page_number, text

ON_A_PAGE = 20


def matching(words):
    """Challans whose number, plate or owner contains these words. What was typed is never run as a pattern."""
    issued = {'status': {'$in': challans.SHOWN_TO_OWNER}}
    if not words:
        return issued
    contains = {'$regex': re.escape(words), '$options': 'i'}
    people = [u['user_id'] for u in db.users.find({'name': contains}).limit(200)]
    cars = db.vehicles.find({'owner_id': {'$in': people}, 'confirmed_at': {'$ne': None}})
    either = [{'violation_id': contains}, {'plate_number': {'$in': [c['plate_number'] for c in cars]}}]
    if plates.clean(words):
        either.append({'plate_number': {'$regex': plates.clean(words)}})
    return {**issued, '$or': either}


@api('GET', who='officer')
def data(request):
    """One page of challans, and how many there are for each status. Both cover every challan, not only this page."""
    wanted, page = text(request.GET, 'status') or 'all', page_number(request)
    late = {'$and': [{'$eq': ['$status', 'unpaid']}, {'$gt': ['$due_at', None]}, {'$lt': ['$due_at', db.now()]}]}
    found = next(db.violations.aggregate([
        {'$match': matching(text(request.GET, 'search'))},
        {'$addFields': {'state': {'$cond': [late, 'overdue', '$status']}}},
        {'$facet': {
            'counts': [{'$group': {'_id': '$state', 'n': {'$sum': 1}}}],
            'rows': [{'$match': {} if wanted == 'all' else {'state': wanted}}, {'$sort': {'created_at': -1, '_id': -1}},
                     {'$skip': (page - 1) * ON_A_PAGE}, {'$limit': ON_A_PAGE}],
        }},
    ]))
    counts = {row['_id']: row['n'] for row in found['counts']}
    counts['all'] = sum(counts.values())
    owners = challans.owners_of([c.get('plate_number') for c in found['rows']])
    return {
        'challans': [challans.present_to_officer(c, owners.get(c.get('plate_number'))) for c in found['rows']],
        'counts': counts,
        'page': page,
        'pages': max(1, -(-counts.get(wanted, 0) // ON_A_PAGE)),
    }


def full(challan):
    if challan['status'] not in challans.SHOWN_TO_OWNER:
        raise Problem('There is no challan with this number.', 404, 'not_found')
    plate = challan.get('plate_number')
    dispute = db.appeals.find_one({'violation_id': challan['violation_id'], 'status': 'waiting'})
    return {**challans.present_to_officer(challan, challans.owners_of([plate]).get(plate)),
            'open_dispute': dispute['appeal_id'] if dispute else None}


@api('GET', who='officer')
def details(request, violation_id):
    return full(challans.get(violation_id))


@api('POST', who='officer')
def remind(request, violation_id):
    return full(challans.remind(violation_id))


@api('POST', who='officer')
def cancel(request, violation_id):
    return full(challans.cancel(violation_id))
