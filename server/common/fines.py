"""
The one table of fines. Every screen and every challan reads it from here.

The amounts are samples, taken from news reports and guides about Gujarat.
Check the state's current notification before real use.
"""
from datetime import datetime, time, timedelta

from django.utils import timezone

RATES = {
    'no_helmet': ('No helmet', 500),
    'triple_riding': ('Three or more on a two-wheeler', 100),
    'no_seatbelt': ('No seat belt', 500),
    'red_light_violation': ('Jumped a red light', 1000),
    'speeding': ('Over the speed limit', 1000),
    'wrong_parking': ('Wrong parking', 500),
}
DAYS_TO_PAY = 30
DAYS_TO_LATE_FEE = 180


def label(offence):
    return RATES[offence][0] if offence in RATES else offence.replace('_', ' ').capitalize()


def title(offences):
    """'No helmet, three or more on a two-wheeler'"""
    words = ', '.join(label(o) for o in offences) or 'Traffic offence'
    return words[0] + words[1:].lower()


def fine_for(offences):
    return sum(RATES[o][1] for o in offences)


def due_from(now):
    """The end of the last day on which it can be paid in time."""
    last = timezone.localdate(now) + timedelta(days=DAYS_TO_PAY)
    return timezone.make_aware(datetime.combine(last, time(23, 59, 59)))


def amounts(challan, now):
    """What a challan costs, part by part, so that no amount is ever a surprise."""
    fine = challan.get('fine_amount', 0)
    since = challan.get('issued_at') or challan['created_at']
    until = challan.get('paid_at') or now
    if challan.get('disputed_at'):  # the time in which an officer looks at a dispute does not count
        until -= (challan.get('answered_at') or until) - challan['disputed_at']
    in_time = challan.get('due_at') and (challan.get('paid_at') or now) <= challan['due_at']
    late = fine / 2 if until - since > timedelta(days=DAYS_TO_LATE_FEE) and not in_time else 0
    late = int(late) if late == int(late) else late
    return {'fine': fine, 'late': late, 'total': fine + late}
