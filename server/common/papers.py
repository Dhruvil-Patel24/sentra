"""Vehicle papers. The citizen uploads them, an officer checks them."""
from . import db, fines, media

PAPERS = {'rc': 'RC', 'insurance': 'Insurance', 'puc': 'PUC'}


def papers_of(vehicle_ids):
    """{vehicle_id: {'rc': {...} or None, 'insurance': ..., 'puc': ...}}"""
    vehicle_ids = list(vehicle_ids)
    found = {v: dict.fromkeys(PAPERS) for v in vehicle_ids}
    for row in db.documents.find({'vehicle_id': {'$in': vehicle_ids}, 'kind': {'$in': list(PAPERS)}}):
        found[row['vehicle_id']][row['kind']] = {'state': row['state'], 'expires_at': row.get('expires_at'),
                                                 'reason': row.get('reason', ''),
                                                 'file': media.address(row.get('file'))}
    return found


def overdue_on(plate):
    """
    The one rule about papers and fines: while a challan is overdue, no new PUC paper is accepted for that vehicle.
    Returns how many are overdue and what they cost.
    """
    if not plate:
        return None
    rows = list(db.violations.find({'plate_number': plate, 'status': 'unpaid', 'due_at': {'$lt': db.now()}}))
    return {'count': len(rows), 'total': sum(fines.amounts(c, db.now())['total'] for c in rows)} if rows else None
