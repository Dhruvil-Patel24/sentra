"""
How many riders the cameras checked, one row for each hour in India's time.

Only a rider whose helmet could be judged is counted. The charts read from here, so they never need made-up numbers.
"""
from datetime import timedelta

from django.utils import timezone

from . import db


def count(bare):
    """One more rider was checked. bare: at least one person on the two-wheeler had no helmet."""
    db.tallies.update_one({'_id': f'{timezone.localtime():%Y-%m-%dT%H}'},
                          {'$inc': {'riders': 1, 'bare': int(bare)}}, upsert=True)


def by_hour():
    """Today, from the first to the last hour in which somebody was seen."""
    rows = {int(r['_id'][-2:]): r for r in db.tallies.find({'_id': {'$regex': f'^{timezone.localtime():%Y-%m-%d}T'}})}
    hours = range(min(rows), max(rows) + 1) if rows else []
    return [{'hour': h, 'riders': rows.get(h, {}).get('riders', 0), 'bare': rows.get(h, {}).get('bare', 0)}
            for h in hours]


def by_day(days):
    first = timezone.localdate() - timedelta(days=days - 1)
    totals = {f'{first + timedelta(days=n):%Y-%m-%d}': [0, 0] for n in range(days)}
    for row in db.tallies.find({'_id': {'$gte': f'{first:%Y-%m-%d}'}}):
        day = totals.get(row['_id'][:10])
        if day:
            day[0] += row.get('riders', 0)
            day[1] += row.get('bare', 0)
    return [{'day': day, 'riders': riders, 'bare': bare} for day, (riders, bare) in totals.items()]
