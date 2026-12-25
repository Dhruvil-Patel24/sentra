"""A citizen's own account and the messages sent to them."""
from bson import ObjectId
from bson.errors import InvalidId

from common import db
from common.web import api, body, text


@api('GET', who='citizen')
def profile(request, user_id):
    user = request.person
    licence = user.get('dl_number') or ''
    return {
        'user_id': user_id,
        'name': user.get('name', ''),
        'mobile_number': user.get('mobile_number', ''),
        'dl_number': f'{licence[:4]} {"•" * (len(licence) - 6)}{licence[-2:]}' if len(licence) > 6 else licence,
        'vehicles': db.vehicles.count_documents({'owner_id': user_id}),
        'face_check': bool(user.get('face')),
    }


@api('GET', 'POST', who='citizen')
def messages(request, user_id):
    """GET gives the unread messages, POST {"id": ...} marks one as read."""
    if request.method == 'POST':
        try:
            wanted = ObjectId(text(body(request), 'id'))
            db.notifications.update_one({'_id': wanted, 'user_id': user_id}, {'$set': {'read_at': db.now()}})
        except InvalidId:
            pass
    rows = db.notifications.find({'user_id': user_id, 'read_at': None}).sort('created_at', -1).limit(5)
    return {'messages': [{'id': str(m['_id']), 'text': m['text'], 'about': m.get('about', {}),
                          'at': m['created_at']} for m in rows]}
