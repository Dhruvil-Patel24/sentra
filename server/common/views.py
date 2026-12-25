from . import db, fines
from .web import api


@api('GET')
def health(request):
    """Is everything running? Also tells the apps whether sample data is loaded, so they can say so."""
    db.client.admin.command('ping')
    return {'server': 'ok', 'database': 'ok', 'sample_data': bool(db.option('sample_data'))}


@api('GET')
def rates(request):
    return {
        'rates': [{'offence': code, 'label': name, 'amount': amount} for code, (name, amount) in fines.RATES.items()],
        'days_to_pay': fines.DAYS_TO_PAY,
        'days_to_late_fee': fines.DAYS_TO_LATE_FEE,
    }
