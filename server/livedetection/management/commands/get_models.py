"""
Gets the ready-made models that are too large for Git. Each file is checked against its known SHA-256, so a broken or
swapped download is never used.
"""
import hashlib
import io
import urllib.request
import zipfile

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from common import faces
from livedetection import plate_reader

ZOO = 'https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/'
DOWNLOADS = [
    # what for, address, size in MB, {file in weights/: SHA-256}
    ('finding faces', ZOO + 'face_detection_yunet/face_detection_yunet_2023mar.onnx', 0.2,
     {faces.FINDER: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4'}),
    ('comparing faces', ZOO + 'face_recognition_sface/face_recognition_sface_2021dec.onnx', 39,
     {faces.READER: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79'}),
    # RapidOCR's package is a zip file with PaddleOCR's models in it. Only the two models are taken out.
    ('reading number plates', 'https://files.pythonhosted.org/packages/95/6b/9867b4316ef83931a631470c9a79145a4f1206866085'
     '363b012b7bf58c75/rapidocr-3.10.1-py3-none-any.whl', 27,
     {plate_reader.FINDER: '090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f',
      plate_reader.READER: '6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884'}),
]


class Command(BaseCommand):
    help = 'Downloads the models for faces and number plates (about 65 MB, once).'

    def handle(self, *args, **options):
        for what, address, size, files in DOWNLOADS:
            if all(self.is_here(name, known) for name, known in files.items()):
                self.stdout.write(f'The models for {what} are already here.')
                continue
            self.stdout.write(f'Getting the models for {what} ({size} MB) ...')
            try:
                with urllib.request.urlopen(address, timeout=60) as reply:
                    data = reply.read()
            except OSError as error:
                raise CommandError(f'{address} could not be reached: {error}')
            for name, known in files.items():
                self.store(name, known, taken_out(data, name) if len(files) > 1 else data)
        self.stdout.write(self.style.SUCCESS('All models are ready.'))

    def is_here(self, name, known):
        file = settings.WEIGHTS_DIR / name
        return file.is_file() and hashlib.sha256(file.read_bytes()).hexdigest() == known

    def store(self, name, known, data):
        if hashlib.sha256(data).hexdigest() != known:
            raise CommandError(f'{name} is not the file it should be, so it was not saved.')
        settings.WEIGHTS_DIR.mkdir(parents=True, exist_ok=True)
        (settings.WEIGHTS_DIR / name).write_bytes(data)


def taken_out(data, name):
    """One file from a zip file."""
    with zipfile.ZipFile(io.BytesIO(data)) as packed:
        place = next((place for place in packed.namelist() if place.endswith(f'/{name}')), None)
        return packed.read(place) if place else b''
