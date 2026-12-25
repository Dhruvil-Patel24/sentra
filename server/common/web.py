"""
What every address of the API shares: allowed methods, sign-in, and errors in plain words.

A view returns a dict. If something is wrong it raises Problem, which becomes
{"error": "a sentence for people", "code": "a word for the app"} with the right HTTP status.
"""
import json
import logging
from functools import wraps

from django.http import JsonResponse
from django.http.response import HttpResponseBase
from pymongo.errors import PyMongoError

log = logging.getLogger('sentra')


class Problem(Exception):
    def __init__(self, message, status=400, code='wrong_input', **more):
        super().__init__(message)
        self.status = status
        self.reply = {'error': message, 'code': code, **more}


def api(*methods, who=None):
    """@api('GET', who='officer'). who is 'officer', 'citizen' or None for everybody."""
    from . import auth

    def wrap(view):
        @wraps(view)
        def answer(request, *args, **kwargs):
            try:
                if request.method not in methods:
                    raise Problem('This address does not support that action.', 405, 'method')
                if who:
                    request.person = auth.person(request, who, kwargs.get('user_id'))
                reply = view(request, *args, **kwargs)
                return reply if isinstance(reply, HttpResponseBase) else JsonResponse(reply, safe=False)
            except Problem as problem:
                return JsonResponse(problem.reply, status=problem.status)
            except PyMongoError:
                log.exception('Database error in %s', request.path)
                return JsonResponse({'error': 'The database can’t be reached. Start MongoDB, then try again.',
                                     'code': 'database'}, status=503)
            except Exception:
                log.exception('Error in %s', request.path)
                return JsonResponse({'error': 'Something went wrong on the server. The details are in its log.',
                                     'code': 'server'}, status=500)
        return answer
    return wrap


def body(request):
    """The JSON that was sent, always as a dict."""
    try:
        data = json.loads(request.body or b'{}')
    except ValueError:
        data = None
    if not isinstance(data, dict):
        raise Problem('The request is not valid JSON.', code='json')
    return data


def text(data, name, longest=200):
    """A trimmed piece of text from the request. Anything that is not text counts as empty."""
    value = data.get(name)
    return value.strip()[:longest] if isinstance(value, str) else ''


def page_number(request):
    raw = request.GET.get('page', '1')
    return max(1, int(raw)) if raw.isdigit() else 1
