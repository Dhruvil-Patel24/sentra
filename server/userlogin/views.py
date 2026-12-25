"""
Sign-in for citizens: mobile number, 6-digit code, and a face check for those who switched it on.

The code is the key. The face is an extra that can be skipped, so nobody is locked out by a bad camera.
"""
import re
import secrets
from datetime import timedelta

from django.conf import settings
from django.utils.crypto import constant_time_compare, salted_hmac
from pymongo.errors import DuplicateKeyError

from common import db, faces, limits, media
from common.auth import make_ticket, make_token, read_ticket
from common.web import Problem, api, body, text

from . import sms

CODE_MINUTES = 5
TRIES = 3


def clean_mobile(raw):
    """10 digits, also when it was typed as +91 98765 43210."""
    digits = re.sub(r'\D', '', raw)
    if len(digits) == 12 and digits.startswith('91'):
        digits = digits[2:]
    if not re.fullmatch(r'[6-9]\d{9}', digits):
        raise Problem('Enter a 10-digit mobile number.', code='mobile')
    return digits


def seal(mobile, code):
    return salted_hmac('sentra.code', f'{mobile}:{code}', algorithm='sha256').hexdigest()


def profile(user):
    return {'user_id': user['user_id'], 'name': user.get('name', ''), 'face_check': bool(user.get('face'))}


def signed_in(user):
    db.users.update_one({'user_id': user['user_id']}, {'$set': {'last_login': db.now()}})
    return {'token': make_token('citizen', user['user_id']), 'user': profile(user)}


@api('POST')
def send_otp(request):
    mobile = clean_mobile(text(body(request), 'mobile_number'))
    limits.allow(f'code-gap:{mobile}', 1, 30, 'Wait a moment before you ask for a new code.')
    limits.allow(f'code-hour:{mobile}', 6, 3600, 'Too many codes were sent to this number. Try again in an hour.')
    code = f'{secrets.randbelow(10 ** 6):06d}'
    sms.send(mobile, f'{code} is your Sentra code. It works for {CODE_MINUTES} minutes.')
    db.otps.update_one({'_id': mobile}, {'$set': {'seal': seal(mobile, code), 'tries': 0,
                                                  'expires_at': db.now() + timedelta(minutes=CODE_MINUTES)}},
                       upsert=True)
    return {'sent': True, 'minutes': CODE_MINUTES, **({'demo_code': code} if settings.DEMO_MODE else {})}


@api('POST')
def verify_otp(request):
    data = body(request)
    mobile, code = clean_mobile(text(data, 'mobile_number')), text(data, 'code')
    # The try is counted before the code is compared, so many requests at once don't give extra tries
    row = db.otps.find_one_and_update({'_id': mobile, 'expires_at': {'$gt': db.now()}, 'tries': {'$lt': TRIES}},
                                      {'$inc': {'tries': 1}})
    if not row:
        raise Problem('This code has ended. Ask for a new one.', code='code_ended')
    if not constant_time_compare(row['seal'], seal(mobile, code)):
        left = TRIES - row['tries'] - 1
        if not left:
            raise Problem('That was the third wrong code. Ask for a new one.', code='code_ended')
        raise Problem(f'That is not the right code. You have {left} more {"try" if left == 1 else "tries"}.',
                      code='wrong_code')
    db.otps.delete_one({'_id': mobile})

    user = db.users.find_one({'mobile_number': mobile})
    return signed_in(user) if user else {'new': True, 'ticket': make_ticket(mobile)}


@api('POST')
def register(request):
    data = body(request)
    mobile = read_ticket(text(data, 'ticket', 500))
    name = ' '.join(text(data, 'name', 80).split())
    licence = re.sub(r'[^A-Z0-9]', '', text(data, 'dl_number').upper())
    if len(name) < 2:
        raise Problem('Write your name as on your licence.', field='name')
    if not re.fullmatch(r'[A-Z]{2}\d[A-Z0-9]{7,13}', licence):
        raise Problem('Write the licence number as on the card, for example GJ01 20190001234.', field='dl_number')
    if db.users.find_one({'dl_number': licence}):
        raise Problem('This licence number already has an account. Sign in with its mobile number.', 409, 'taken',
                      field='dl_number')
    user = {'user_id': f'USR-{secrets.token_hex(4).upper()}', 'name': name, 'mobile_number': mobile,
            'dl_number': licence, 'face': None, 'created_at': db.now()}
    try:
        db.users.insert_one(user)
    except DuplicateKeyError:
        raise Problem('This mobile number already has an account. Sign in with it.', 409, 'taken')
    return signed_in(user)


@api('POST', who='citizen')
def face_login(request):
    """Compares a new picture with the stored numbers. The picture itself is never kept."""
    stored = request.person.get('face')
    if not stored:
        raise Problem('The face check is switched off for this account.', 409, 'no_face_stored')
    # The app sends about one picture a second until it fits
    limits.allow(f"face:{request.person['user_id']}", 60, 600, 'Too many tries. Go on with the code alone.')
    face = faces.read(media.open_image(media.read_upload(request)))
    score = faces.likeness(face.pop('numbers'), stored['numbers'])
    return {**face, 'same': score >= faces.NEEDED, 'likeness': round(max(0, score), 2), 'needed': faces.NEEDED}


@api('POST', 'DELETE', who='citizen')
def update_face(request):
    """Switches the face check on with a new picture, or off. Off also deletes the stored numbers."""
    mine = {'user_id': request.person['user_id']}
    if request.method == 'DELETE':
        db.users.update_one(mine, {'$set': {'face': None}})
        return {'face_check': False}
    face = faces.read(media.open_image(media.read_upload(request)))
    db.users.update_one(mine, {'$set': {'face': {'numbers': face.pop('numbers'), 'added_at': db.now()}}})
    return {**face, 'face_check': True}
