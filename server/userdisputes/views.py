"""Disputes: the citizen says what is wrong, the officer decides and has to give a reason."""
from pymongo import ReturnDocument

from common import challans, db, fines, media
from common.web import Problem, api, body, text

REASONS = ('I was wearing a helmet', 'The number plate is not mine', 'I sold this vehicle', 'Something else')


# ---------- Citizen ----------

@api('GET', who='citizen')
def own_history(request, user_id):
    rows = db.appeals.find({'user_id': user_id}).sort('created_at', -1)
    return {'disputes': [{'id': d['appeal_id'], 'challan': d['violation_id'], 'reason': d['reason'], 'text': d['text'],
                          'status': d['status'], 'reply': d.get('reply', ''), 'at': d['created_at'],
                          'file': media.address(d.get('file'))} for d in rows]}


@api('POST', who='citizen')
def submit(request, user_id):
    challan = challans.get_own(text(request.POST, 'violation_id'), user_id)
    reason, words = text(request.POST, 'reason'), text(request.POST, 'text', 2000)
    if reason not in REASONS:
        raise Problem('Choose what is wrong with this challan.')
    if len(words) < 8:
        raise Problem('Write one or two sentences, so the officer knows what to check.')
    if db.appeals.find_one({'violation_id': challan['violation_id']}):
        raise Problem('You have already disputed this challan.', 409, 'disputed')
    if challan['status'] != 'unpaid':
        raise Problem('Only an unpaid challan can be disputed.', 409, 'changed')
    file = media.save_paper(media.read_upload(request), 'disputes') if request.FILES.get('file') else None

    challans.move(challan['violation_id'], ['unpaid'], 'Disputed by the owner', status='disputed',
                  disputed_at=db.now())
    dispute_id = f"D-{db.next_number('dispute', 101)}"
    db.appeals.insert_one({'appeal_id': dispute_id, 'violation_id': challan['violation_id'], 'user_id': user_id,
                           'reason': reason, 'text': words, 'file': file, 'status': 'waiting',
                           'created_at': db.now()})
    return {'id': dispute_id}


# ---------- Officer ----------

@api('GET', who='officer')
def all_history(request):
    """Waiting disputes first, oldest at the top. Then the last answered ones."""
    waiting = list(db.appeals.find({'status': 'waiting'}).sort('created_at', 1))
    answered = list(db.appeals.find({'status': {'$ne': 'waiting'}}).sort('decided_at', -1).limit(30))
    rows = waiting + answered
    cases = {c['violation_id']: c
             for c in db.violations.find({'violation_id': {'$in': [d['violation_id'] for d in rows]}})}
    owners = challans.owners_of([c.get('plate_number') for c in cases.values()])
    names = {u['user_id']: u.get('name', '')
             for u in db.users.find({'user_id': {'$in': [d['user_id'] for d in rows]}})}
    reply = []
    for d in rows:
        case = cases.get(d['violation_id'])
        if case:
            reply.append({
                'id': d['appeal_id'], 'reason': d['reason'], 'text': d['text'], 'status': d['status'],
                'reply': d.get('reply', ''), 'by': names.get(d['user_id'], ''), 'at': d['created_at'],
                'decided_at': d.get('decided_at'), 'file': media.address(d.get('file')),
                'challan': challans.present_to_officer(case, owners.get(case.get('plate_number'))),
            })
    return {'disputes': reply}


@api('POST', who='officer')
def decide(request, dispute_id):
    data = body(request)
    accept, reply = data.get('accept'), text(data, 'reply', 2000)
    if not isinstance(accept, bool):
        raise Problem('Say whether the dispute is accepted.')
    if len(reply) < 5:
        raise Problem('Write a short reply. The owner sees it with your decision.')
    dispute = db.appeals.find_one_and_update(
        {'appeal_id': dispute_id, 'status': 'waiting'},
        {'$set': {'status': 'accepted' if accept else 'kept', 'reply': reply, 'decided_at': db.now(),
                  'decided_by': request.person['username']}}, return_document=ReturnDocument.AFTER)
    if not dispute:
        raise Problem('This dispute is already answered.', 409, 'changed')

    number = dispute['violation_id']
    if accept:
        challans.move(number, ['disputed'], 'Dispute accepted, challan cancelled', status='cancelled')
        challans.notify(dispute['user_id'], f'Your dispute was accepted. Challan {number} is cancelled.',
                        violation_id=number)
    else:
        challans.move(number, ['disputed'], 'Dispute not accepted, fine stays', status='unpaid',
                      answered_at=db.now(), due_at=fines.due_from(db.now()))
        challans.notify(dispute['user_id'], f'Your dispute about challan {number} was not accepted. '
                                            'Open it to read why.', violation_id=number)
    return {'id': dispute_id, 'status': dispute['status']}
