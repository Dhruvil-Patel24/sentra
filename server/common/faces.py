"""
Finding and comparing faces with two small models that ship with OpenCV's model zoo.

YuNet (MIT) finds the face. SFace (Apache 2.0) turns it into 128 numbers, and two sets of numbers can be
compared. Both run on a normal CPU in a few hundredths of a second. Get them with: python manage.py get_models
"""
import threading
from functools import lru_cache

import cv2
import numpy as np
from django.conf import settings

from .web import Problem

FINDER = 'face_detection_yunet_2023mar.onnx'
READER = 'face_recognition_sface_2021dec.onnx'
NEEDED = 0.363  # the level the makers of SFace found on the LFW test pictures
_one_at_a_time = threading.Lock()


def _file(name):
    path = settings.WEIGHTS_DIR / name
    if not path.is_file():
        raise Problem('The face check is not set up on this server. Run: python manage.py get_models', 503,
                      'no_face_model')
    return str(path)


@lru_cache(maxsize=1)
def _finder():
    return cv2.FaceDetectorYN.create(_file(FINDER), '', (320, 320), 0.8)


@lru_cache(maxsize=1)
def _reader():
    return cv2.FaceRecognizerSF.create(_file(READER), '')


def find(picture):
    """Every face in a BGR picture as rows of x, y, width, height, ten landmark values and a score."""
    height, width = picture.shape[:2]
    with _one_at_a_time:
        finder = _finder()
        finder.setInputSize((width, height))
        _, rows = finder.detect(picture)
    return [] if rows is None else rows


def read(image):
    """The one face in a Pillow picture: where it is, how sure the finder is, and its 128 numbers."""
    image = image.copy()
    image.thumbnail((640, 640))
    picture = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)
    faces = find(picture)
    if len(faces) == 0:
        raise Problem('No face was found. Look at the camera, with light on your face.', code='no_face')
    if len(faces) > 1:
        raise Problem('More than one face is in the picture. Only you should be in it.', code='many_faces')
    face = faces[0]
    with _one_at_a_time:
        reader = _reader()
        numbers = reader.feature(reader.alignCrop(picture, face)).flatten()
    return {
        'size': [image.width, image.height],
        'box': [round(float(v)) for v in face[:4]],
        'score': round(float(face[-1]), 3),
        'numbers': [round(float(v), 5) for v in numbers],
    }


def likeness(one, other):
    """1.0 for the same picture, about 0 for two strangers."""
    a, b = np.asarray(one, float), np.asarray(other, float)
    return float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b)))
