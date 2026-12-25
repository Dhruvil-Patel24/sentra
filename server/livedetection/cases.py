"""
Turns what a camera saw into a case for an officer. A case is never a challan: a person has to approve it first.

The photo is stored without any drawing on it. The boxes are kept beside it as numbers, so the officer can switch them
off and look at the bare picture.
"""
from datetime import timedelta

import cv2
from PIL import Image

from common import challans, db, media

SAME_PLATE_MINUTES = 10


def cut(picture, boxes, around):
    """The part of a picture with all these boxes in it, and some space around them."""
    high, wide = picture.shape[:2]
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    dx, dy = (x1 - x0) * around, (y1 - y0) * around
    left, top = max(0, round(x0 - dx)), max(0, round(y0 - dy))
    return picture[top:min(high, round(y1 + dy)), left:min(wide, round(x1 + dx))]


def as_image(picture):
    return Image.fromarray(cv2.cvtColor(picture, cv2.COLOR_BGR2RGB))


def larger(picture, longest):
    """Small crops are blown up smoothly, so the officer does not have to look at a stamp."""
    scale = longest / max(picture.shape[:2])
    return cv2.resize(picture, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC) if scale > 1 else picture


def seen_lately(plate):
    """The same vehicle is reported once in ten minutes, however many cameras see it."""
    since = db.now() - timedelta(minutes=SAME_PLATE_MINUTES)
    return bool(plate) and db.violations.count_documents({'plate_number': plate, 'created_at': {'$gte': since}}) > 0


def open_case(picture, rider, offences, confidence, place, camera_id=None, plate='', plate_conf=0, agree=None,
              model=None):
    """rider is one entry of detector.look()['riders']. Returns the number of the case, or None for a repeat."""
    if seen_lately(plate):
        return None
    high, wide = picture.shape[:2]
    heads = [h['box'] for h in rider['heads']]
    boxes = ([{'kind': 'two', 'box': rider['box'], 'conf': rider['conf']}]
             + [{'kind': 'head', **head} for head in rider['heads']]
             + ([{'kind': 'plate', **rider['plate']}] if rider['plate'] else []))
    photo = {
        'frame': media.save_image(as_image(picture), 'cases'),
        'head': media.save_image(as_image(larger(cut(picture, heads or [rider['box']], 0.4), 480)), 'cases'),
        'plate': (media.save_image(as_image(larger(cut(picture, [rider['plate']['box']], 0.12), 480)), 'cases')
                  if rider['plate'] else None),
        'size': [wide, high],
        'boxes': boxes,
    }
    number = f"SN-{db.next_number('case', 1001)}"
    db.violations.insert_one({
        'violation_id': number, 'status': 'waiting', 'offences': offences, 'plate_number': plate,
        'plate_conf': plate_conf, 'created_at': db.now(), 'updated_at': db.now(), 'place': place,
        'camera_id': camera_id, 'photo': photo, 'confidence': round(confidence, 3), 'agree': agree,
        'frames': 10 if agree else 1, 'model': model, 'log': [challans.line('Seen by the camera')],
    })
    return number
