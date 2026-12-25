import logging

from django.conf import settings

from common.web import Problem

log = logging.getLogger('sentra')


def send(mobile_number, message):
    """
    Sends a text message. No SMS service is connected yet: put its call here and set DEMO_MODE=false.
    In demo mode nothing is sent. The sign-in code is then shown on the page, marked as a demo.
    """
    if not settings.DEMO_MODE:
        raise Problem('Text messages are not set up on this server yet.', 503, 'no_sms')
    log.info('Demo mode: no SMS was sent to the number ending in %s', mobile_number[-2:])
