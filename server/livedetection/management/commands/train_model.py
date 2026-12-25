import os
import traceback

from bson import ObjectId
from django.conf import settings
from django.core.management.base import BaseCommand

from common import db
from livedetection import runs, training


class Command(BaseCommand):
    help = 'Trains the helmet model with the photos in livedetection/data and measures it on the test photos.'

    def add_arguments(self, parser):
        parser.add_argument('--rounds', type=int, default=100)
        parser.add_argument('--size', type=int, default=640)
        parser.add_argument('--batch', type=int, default=8)
        parser.add_argument('--run', help='row in training_logs, given by the web app')

    def handle(self, *args, rounds, size, batch, run, **options):
        data, weights = settings.DATASET_DIR, settings.WEIGHTS_DIR
        missing = training.what_is_missing(data)
        if missing:
            self.stderr.write(missing)
            return
        latest = runs.latest()
        if not run and latest and latest['state'] == 'running':
            self.stderr.write('Training is already running. Stop it on the Model page first.')
            return
        if run:
            row = ObjectId(run)
        else:
            row = db.training_logs.insert_one({'state': 'running', 'version': training.next_name(weights), 'round': 0,
                                               'rounds': rounds, 'scores': [], 'started_at': db.now(),
                                               'beat_at': db.now()}).inserted_id

        def write(**fields):
            db.training_logs.update_one({'_id': row}, {'$set': {**fields, 'beat_at': db.now()}})

        def on_round(number, score):
            db.training_logs.update_one({'_id': row}, {'$set': {'round': number, 'beat_at': db.now(),
                                                                 'state': 'running'},
                                                       '$push': {'scores': score}})

        def stop():
            found = db.training_logs.find_one_and_update({'_id': row}, {'$set': {'beat_at': db.now()}})
            return bool(found and found.get('stop'))

        write(photos=training.count(data)['photos'])
        try:
            # Windows starts helper processes slowly and each one takes memory, so the photos are read in this process
            card = training.train(data, weights, rounds, size, batch, on_round=on_round, stop=stop,
                                  workers=0 if os.name == 'nt' else 4)
        except (training.Stopped, KeyboardInterrupt):
            write(state='stopped', message='Training was stopped. No new version was saved.')
            self.stdout.write('Stopped.')
        except (Exception, SystemExit) as error:
            traceback.print_exc()
            write(state='failed', message=f'Training did not finish: {str(error)[:200] or type(error).__name__}')
        else:
            write(state='done', version=card['name'])
            self.stdout.write(self.style.SUCCESS(f"{card['name']} is ready."))
