import logging
import os
import sys
import threading

from django.apps import AppConfig

log = logging.getLogger('sentra')


def serving():
    """True only in the process that answers requests: not in other commands, and not in the first of the two
    processes of runserver, which only waits for changed files."""
    if 'gunicorn' in sys.argv[0]:
        return True
    return 'runserver' in sys.argv and ('--noreload' in sys.argv or os.environ.get('RUN_MAIN') == 'true')


class CommonConfig(AppConfig):
    name = 'common'

    def ready(self):
        # Beside the start-up, so that a stopped database never delays it
        if serving():
            threading.Thread(target=self.prepare_database, daemon=True).start()

    @staticmethod
    def prepare_database():
        from . import db
        try:
            db.ensure_indexes()
        except Exception as error:
            log.warning('MongoDB is not ready: %s', str(error).split(',')[0])
