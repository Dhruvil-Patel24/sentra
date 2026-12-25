from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from livedetection import dataset, training


class Command(BaseCommand):
    help = 'Downloads the photos the helmet model learns from (about 490 MB, once) and adds the checked labels.'

    def add_arguments(self, parser):
        parser.add_argument('--keep', action='store_true', help='keep the downloaded archives')

    def handle(self, *args, keep, **options):
        try:
            dataset.get(settings.DATASET_DIR, tell=self.stdout.write, keep=keep)
        except OSError as error:
            raise CommandError(f'The photos could not be downloaded: {error}')
        found = training.count(settings.DATASET_DIR)
        boxes = ', '.join(f'{number} {name}' for name, number in found['boxes'].items())
        self.stdout.write(self.style.SUCCESS(f"{found['photos']} labelled photos: {boxes}."))
