"""The numbers on the officer's first page. Each one is counted in the database, none is filled in."""
from django.utils import timezone

from common import challans, db, tallies
from common.papers import PAPERS
from common.web import api
from livefeed import watch


@api('GET', who='officer')
def stats(request):
    today = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    hours = tallies.by_hour()
    paid = next(db.payments.aggregate([{'$match': {'created_at': {'$gte': today}}},
                                       {'$group': {'_id': None, 'sum': {'$sum': '$total'}}}]), {'sum': 0})
    return {
        'waiting': {
            'cases': db.violations.count_documents({'status': 'waiting'}),
            'disputes': db.appeals.count_documents({'status': 'waiting'}),
            'papers': db.documents.count_documents({'state': 'sent', 'kind': {'$in': list(PAPERS)}}),
            'cameras_offline': sum(not camera['on'] for camera in watch.cameras()),
        },
        'today': {
            'riders': sum(h['riders'] for h in hours),
            'bare': sum(h['bare'] for h in hours),
            'issued': db.violations.count_documents({'issued_at': {'$gte': today},
                                                     'status': {'$in': challans.SHOWN_TO_OWNER}}),
            'paid': paid['sum'],
        },
        'hours': hours,
    }


@api('GET', who='officer')
def trends(request):
    return {'days': tallies.by_day(14)}
