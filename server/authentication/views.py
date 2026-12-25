"""Sign-in for officers. Accounts are made with: python manage.py create_officer"""
from django.contrib.auth.hashers import check_password, make_password

from common import db, limits
from common.auth import HOURS, make_token
from common.web import Problem, api, body, text


@api('POST')
def login(request):
    data = body(request)
    username, password = text(data, 'username').lower(), text(data, 'password')
    if not username or not password:
        raise Problem('Enter your officer ID and password.')
    key = f'officer-login:{username}'
    limits.allow(key, 10, 600, 'Too many wrong tries. Wait ten minutes, then try again.')

    officer = db.officers.find_one({'username': username})
    if officer:
        right = check_password(password, officer['password'])
    else:
        make_password(password)  # takes as long as a real check, so the reply time does not tell which IDs exist
        right = False
    if not right:
        raise Problem('Wrong ID or password.', 401, 'wrong_login')

    limits.forget(key)
    return {'token': make_token('officer', username), 'hours': HOURS, 'officer': {'name': officer['name']}}
