"""
The one place that talks to MongoDB. Its address comes from MONGO_URI in server/.env.

Collections
    officers       people who work in the admin app
    users          citizens; the numbers of their face are kept only if they agreed
    vehicles       number plate, type and owner
    documents      one row for each paper (RC, insurance, PUC)
    violations     a case from the moment a camera sees it until it is paid or cancelled
    appeals        disputes about a challan, with the officer's reply
    payments, notifications, cameras
    tallies        riders seen in each hour, used for the charts
    training_logs  every training round with its scores
"""
import logging
from datetime import datetime, timezone

from django.conf import settings
from pymongo import MongoClient, ReturnDocument
from pymongo.errors import PyMongoError

log = logging.getLogger('sentra')

# The client connects on first use, so the server also starts while MongoDB is down
client = MongoClient(settings.MONGO_URI, tz_aware=True, serverSelectionTimeoutMS=4000)
database = client[settings.MONGO_DB]

officers = database['officers']
users = database['users']
vehicles = database['vehicles']
documents = database['documents']
violations = database['violations']
appeals = database['appeals']
payments = database['payments']
notifications = database['notifications']
cameras = database['cameras']
tallies = database['tallies']
training_logs = database['training_logs']
otps = database['otps']
limits = database['limits']
counters = database['counters']
options = database['settings']


def now():
    return datetime.now(timezone.utc)


def next_number(name, first):
    """1048, 1049, ... Two requests at the same moment never get the same number."""
    row = counters.find_one_and_update({'_id': name}, {'$inc': {'value': 1}}, upsert=True,
                                       return_document=ReturnDocument.AFTER)
    return first + row['value'] - 1


def option(name, default=None):
    row = options.find_one({'_id': name})
    return row['value'] if row else default


def set_option(name, value):
    options.update_one({'_id': name}, {'$set': {'value': value}}, upsert=True)


def ensure_indexes():
    text = {'$type': 'string'}
    wanted = [
        (officers, 'username', {'unique': True}),
        (users, 'user_id', {'unique': True}),
        (users, 'mobile_number', {'unique': True, 'partialFilterExpression': {'mobile_number': text}}),
        (vehicles, 'vehicle_id', {'unique': True}),
        (vehicles, 'plate_number', {'unique': True, 'partialFilterExpression': {'plate_number': text}}),
        (vehicles, 'owner_id', {}),
        (documents, [('vehicle_id', 1), ('kind', 1)], {}),
        (violations, 'violation_id', {'unique': True}),
        (violations, [('status', 1), ('created_at', -1)], {}),
        (violations, 'plate_number', {}),
        (appeals, 'violation_id', {}),
        (notifications, [('user_id', 1), ('created_at', -1)], {}),
        (otps, 'expires_at', {'expireAfterSeconds': 0}),
        (limits, 'ends_at', {'expireAfterSeconds': 0}),
    ]
    for collection, keys, extra in wanted:
        try:
            collection.create_index(keys, **extra)
        except PyMongoError as error:
            # Old rows can break a rule, for example two people with one number. The server still works.
            log.warning('Index on %s.%s was not made: %s', collection.name, keys, str(error).split(',')[0])
