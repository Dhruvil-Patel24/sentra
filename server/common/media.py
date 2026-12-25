"""
Pictures and papers on disk.

- File names are made here. Nothing from the upload ends up in a path.
- A picture is opened and written again, which also drops hidden data such as where it was taken.
- Files leave the server only through a signed address that works for two to three hours. Only the API hands
  these addresses out, so whoever has one was allowed to see the file.
"""
import io
import time
import uuid

from django.conf import settings
from django.core import signing
from django.http import FileResponse
from PIL import Image, ImageOps, UnidentifiedImageError

from . import db
from .web import Problem, api

LARGEST = 10 * 1024 * 1024
TYPES = {'.jpg': 'image/jpeg', '.pdf': 'application/pdf'}
Image.MAX_IMAGE_PIXELS = 50_000_000


def open_image(data):
    """A checked RGB picture, the right way up."""
    try:
        image = Image.open(io.BytesIO(data))
        if image.format not in ('JPEG', 'MPO', 'PNG', 'WEBP'):
            raise UnidentifiedImageError
        return ImageOps.exif_transpose(image).convert('RGB')
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        raise Problem('That file is not a picture we can read. Use a JPG or PNG.', code='not_a_picture')


def read_upload(request, name='file'):
    """The bytes of one uploaded file, at most 10 MB."""
    upload = request.FILES.get(name)
    if not upload:
        raise Problem('Choose a file first.', code='no_file')
    if upload.size > LARGEST:
        raise Problem('That file is over 10 MB. Choose a smaller one.', 413, 'too_big')
    return upload.read()


def save_image(image, folder, longest=1920):
    image = image.copy()
    image.thumbnail((longest, longest))
    path = new_path(folder, '.jpg')
    image.save(settings.MEDIA_ROOT / path, 'JPEG', quality=88)
    return path


def save_paper(data, folder):
    """A picture or a PDF, for vehicle papers and for proof in a dispute."""
    if not data.startswith(b'%PDF-'):
        return save_image(open_image(data), folder)
    path = new_path(folder, '.pdf')
    (settings.MEDIA_ROOT / path).write_bytes(data)
    return path


def new_path(folder, ending):
    path = f'{folder}/{db.now():%Y-%m}/{uuid.uuid4().hex}{ending}'
    (settings.MEDIA_ROOT / path).parent.mkdir(parents=True, exist_ok=True)
    return path


def address(path):
    """The signed address of a stored file, or None when there is no file."""
    if not path:
        return None
    # The hour is signed with it. Within the hour the address stays the same, so browsers don't load pictures again.
    return f'/api/media/{signing.Signer(salt="sentra.media").sign_object([path, hour()])}/'


def hour():
    return int(time.time() // 3600)


@api('GET')
def serve(request, key):
    try:
        path, made = signing.Signer(salt='sentra.media').unsign_object(key)
        if hour() - made > 2:
            raise signing.SignatureExpired
    except signing.BadSignature:
        raise Problem('This picture address has ended. Reload the page.', 404, 'not_found')
    root = settings.MEDIA_ROOT.resolve()
    file = (root / path).resolve()
    if not file.is_relative_to(root) or not file.is_file() or file.suffix not in TYPES:
        raise Problem('The file is not there any more.', 404, 'not_found')
    reply = FileResponse(file.open('rb'), content_type=TYPES[file.suffix], as_attachment=file.suffix == '.pdf',
                         filename=f'paper{file.suffix}')
    reply['X-Content-Type-Options'] = 'nosniff'
    reply['Cache-Control'] = 'private, max-age=3600'
    return reply
