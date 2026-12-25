"""Slows down guessing: at most so many tries in so many seconds."""
from datetime import timedelta

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from . import db
from .web import Problem


def allow(key, most, seconds, message):
    """Counts this try and refuses it when there were too many."""
    now = db.now()
    fresh = {'$set': {'count': 0, 'ends_at': now + timedelta(seconds=seconds)}}
    try:
        # MongoDB clears ended rows about once a minute, so an ended row is reset here
        db.limits.update_one({'_id': key, 'ends_at': {'$lte': now}}, fresh, upsert=True)
    except DuplicateKeyError:
        pass  # the row exists and is still running
    row = db.limits.find_one_and_update({'_id': key}, {'$inc': {'count': 1}}, return_document=ReturnDocument.AFTER)
    if row and row['count'] > most:
        wait = max(1, int((row['ends_at'] - now).total_seconds()))
        raise Problem(message, 429, 'too_many', wait=wait)


def forget(key):
    db.limits.delete_one({'_id': key})
