"""
Who is asking? A token is signed with SECRET_KEY, says 'officer' or 'citizen' and ends after 8 hours.
Nothing is trusted from the page itself: a changed token no longer fits its signature.
"""
from django.core import signing

from . import db
from .web import Problem

HOURS = 8
TICKET_MINUTES = 15


def make_token(kind, who):
    return signing.dumps({'kind': kind, 'id': who}, salt='sentra.token')


def person(request, kind, user_id=None):
    """The officer or citizen behind this request. Refuses everybody else."""
    word, _, token = request.headers.get('Authorization', '').partition(' ')
    if word != 'Bearer' or not token:
        raise Problem('Sign in to continue.', 401, 'signed_out')
    try:
        claim = signing.loads(token, salt='sentra.token', max_age=HOURS * 3600)
    except signing.SignatureExpired:
        raise Problem('Your sign-in has ended. Sign in again.', 401, 'signed_out')
    except signing.BadSignature:
        raise Problem('Sign in to continue.', 401, 'signed_out')
    if claim['kind'] != kind:
        raise Problem('This page is not open to your account.', 403, 'not_allowed')
    if user_id is not None and user_id != claim['id']:
        raise Problem('This belongs to somebody else.', 403, 'not_allowed')
    found = (db.officers.find_one({'username': claim['id']}) if kind == 'officer'
             else db.users.find_one({'user_id': claim['id']}))
    if not found:
        raise Problem('This account no longer exists.', 401, 'signed_out')
    return found


def make_ticket(mobile_number):
    """Proof that a mobile number was confirmed with a code. Needed to create an account."""
    return signing.dumps(mobile_number, salt='sentra.ticket')


def read_ticket(ticket):
    try:
        return signing.loads(ticket or '', salt='sentra.ticket', max_age=TICKET_MINUTES * 60)
    except signing.BadSignature:
        raise Problem('Confirm your mobile number first.', 401, 'no_ticket')
