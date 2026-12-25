"""
Training from the web app. It runs as a program of its own (python manage.py train_model), so the server keeps
answering, and closing the page changes nothing. The two talk through one row in training_logs.
"""
import subprocess
import sys
from datetime import timedelta

from django.conf import settings

from common import db
from common.web import Problem

from . import training

SILENT_FOR = timedelta(minutes=5)  # a run that says nothing for so long has died, for example with the computer


def photo_folder():
    return settings.DATASET_DIR


def latest():
    row = db.training_logs.find_one({'state': {'$exists': True}}, sort=[('started_at', -1)])
    if row and row['state'] == 'running' and db.now() - row['beat_at'] > SILENT_FOR:
        db.training_logs.update_one({'_id': row['_id'], 'state': 'running'}, {'$set': {
            'state': 'failed', 'message': 'Training stopped without a word. The last lines are in data/training.log.'}})
        row = db.training_logs.find_one({'_id': row['_id']})
    return row


def status():
    row = latest()
    if not row:
        return None
    return {k: row.get(k) for k in ('state', 'version', 'round', 'rounds', 'scores', 'started_at', 'beat_at',
                                    'message', 'photos')} | {'stopping': bool(row.get('stop'))}


def start(rounds):
    if isinstance(rounds, bool) or not isinstance(rounds, int) or not 1 <= rounds <= 300:
        raise Problem('Choose between 1 and 300 rounds.')
    row = latest()
    if row and row['state'] == 'running':
        raise Problem('Training is already running.', 409, 'running')
    missing = training.what_is_missing(photo_folder())
    if missing:
        raise Problem(missing, 409, 'no_photos')

    run = db.training_logs.insert_one({'state': 'running', 'version': training.next_name(settings.WEIGHTS_DIR),
                                       'round': 0, 'rounds': rounds, 'scores': [], 'started_at': db.now(),
                                       'beat_at': db.now()}).inserted_id
    command = [sys.executable, str(settings.BASE_DIR / 'manage.py'), 'train_model', '--run', str(run),
               '--rounds', str(rounds)]
    how = ({'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.BELOW_NORMAL_PRIORITY_CLASS}
           if sys.platform == 'win32' else {'start_new_session': True})
    with open(photo_folder() / 'training.log', 'w', encoding='utf-8') as log:
        subprocess.Popen(command, cwd=settings.BASE_DIR, stdout=log, stderr=subprocess.STDOUT,
                         stdin=subprocess.DEVNULL, **how)
    return status()


def stop():
    """Asks the run to stop. It looks for this after every few pictures."""
    row = latest()
    if not row or row['state'] != 'running':
        raise Problem('No training is running.', 409, 'not_running')
    db.training_logs.update_one({'_id': row['_id']}, {'$set': {'stop': True}})
    return status()
