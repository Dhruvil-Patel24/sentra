"""
Trains the helmet model and measures it on photos it has never seen.

    python training.py --data data --weights weights --rounds 100

It needs nothing from the web app, so the same file runs on this computer and on a free GPU in Colab
(notebooks/train_on_colab.ipynb).

Photos   data/images/<place>__<name>.jpg
Labels   data/labels/<place>__<name>.txt   one line for each box: class x y width height, all from 0 to 1.
         An empty file means there is nothing to find in the photo. That is useful too.
         dataset.py gets a first set of labelled photos.
Result   weights/helmet-v1.pt, and weights/helmet-v1.json with its scores on the test photos

All photos of one place are on one side only: for learning, for checking on the way, or for the final test. Pictures from
one street look alike. If they were on both sides, the score would look great and mean nothing.
"""
import argparse
import collections
import functools
import hashlib
import json
import os
import pathlib
import random
import re
import shutil
import time
from datetime import datetime, timezone

CLASSES = ('rider', 'helmet', 'no_helmet', 'plate')
WANTED = 1500  # labelled boxes of each class for a model that can be relied on
PICTURES = {'.jpg', '.jpeg', '.png', '.webp'}
SIDES = ('train', 'val', 'test')
LEVELS = [round(0.3 + 0.05 * n, 2) for n in range(14)]
HEADS = {CLASSES.index('helmet'), CLASSES.index('no_helmet')}


class Stopped(Exception):
    """Somebody pressed stop."""


# ---------- Photos ----------

def side_of(photo):
    """'train', 'val' or 'test'. It depends only on the place, so a place never changes sides when photos are added."""
    place = photo.stem.split('__')[0]
    spot = int(hashlib.md5(place.encode()).hexdigest(), 16) % 100
    return 'test' if spot < 15 else 'val' if spot < 30 else 'train'


def labelled(data):
    """[(photo, label file)] of every photo that has a label file."""
    data = pathlib.Path(data)
    found = sorted(p for p in (data / 'images').glob('*') if p.suffix.lower() in PICTURES)
    return [(p, label) for p in found if (label := data / 'labels' / f'{p.stem}.txt').is_file()]


def count(data):
    """What there is to learn from. Counted again at most once a minute."""
    return _count(str(data), int(time.time() // 60))


@functools.lru_cache(maxsize=2)
def _count(data, minute):
    boxes, sides = collections.Counter(), collections.Counter()
    photos = labelled(data)
    for photo, label in photos:
        sides[side_of(photo)] += 1
        boxes.update(box[0] for box in boxes_of(label))
    return {'photos': len(photos), 'boxes': {name: boxes[n] for n, name in enumerate(CLASSES)},
            'sides': {side: sides[side] for side in SIDES}}


def what_is_missing(data):
    """One sentence about why training can't start, or None."""
    now = count(data)
    if not now['photos']:
        return 'There are no labelled photos yet. Get a first set with: python manage.py get_photos'
    empty = [side for side in SIDES if not now['sides'][side]]
    if empty:
        return 'The photos come from too few places. Some have to be kept for the test, so add photos from more places.'
    if not (now['boxes']['helmet'] and now['boxes']['no_helmet']):
        return 'The labels need both heads with a helmet and heads without one.'
    return None


def boxes_of(label):
    """[(class, x, y, width, height)] from a label file."""
    lines = (line.split() for line in label.read_text('utf-8').splitlines())
    return [(int(line[0]), *map(float, line[1:5])) for line in lines if line]


def close_ups(data):
    """
    Cuts a close-up around the largest head of every learning photo. On the road heads are small, and a model that has
    seen only those does not know a face right in front of a webcam. Validation and test keep their whole photos.
    """
    from PIL import Image, ImageOps
    folder = pathlib.Path(data) / 'near'
    shutil.rmtree(folder, ignore_errors=True)
    for part in ('images', 'labels'):
        (folder / part).mkdir(parents=True)
    made = []
    for photo, label in labelled(data):
        boxes = boxes_of(label)
        heads = [box for box in boxes if box[0] in HEADS]
        if side_of(photo) != 'train' or not heads:
            continue
        luck = random.Random(photo.stem)  # the same photo is always cut in the same way
        with Image.open(photo) as picture:
            picture = ImageOps.exif_transpose(picture).convert('RGB')
        largest = max(heads, key=lambda box: box[4])
        tries = (cut_near(picture.size, boxes, largest, share, luck) for share in luck.sample((0.3, 0.45, 0.6), 3))
        cut = next(filter(None, tries), None)
        if not cut:
            continue
        (left, top, right, bottom), inside = cut
        picture.crop((left, top, right, bottom)).save(folder / 'images' / f'{photo.stem}.jpg', quality=92)
        lines = [' '.join([str(kind), *(f'{value:.4f}' for value in box)]) for kind, *box in inside]
        (folder / 'labels' / f'{photo.stem}.txt').write_text('\n'.join(lines), encoding='utf-8')
        made.append(folder / 'images' / f'{photo.stem}.jpg')
    return made


def cut_near(size, boxes, head, share, luck):
    """
    The part of a photo in which this head is `share` of the height: ((left, top, right, bottom) in pixels, its boxes).
    None if the head is too small for that or large already, or if a rider would be neither inside nor outside.
    """
    wide, high = size
    _, x, y, _, tall = head
    if tall * high < 56 or tall > 0.4:
        return None
    height = min(high, tall * high / share)
    width = min(wide, height * 4 / 3)
    left = min(max(0, x * wide - width * luck.uniform(0.35, 0.65)), wide - width)
    top = min(max(0, y * high - height * luck.uniform(0.35, 0.55)), high - height)
    inside = []
    for kind, bx, by, bw, bh in boxes:
        x0, x1 = (bx - bw / 2) * wide - left, (bx + bw / 2) * wide - left
        y0, y1 = (by - bh / 2) * high - top, (by + bh / 2) * high - top
        nx0, nx1, ny0, ny1 = max(0, x0), min(width, x1), max(0, y0), min(height, y1)
        seen = max(0, nx1 - nx0) * max(0, ny1 - ny0) / ((x1 - x0) * (y1 - y0) or 1)
        if kind == 0 and 0.3 < seen < 0.55:
            return None
        if seen > 0.5:
            inside.append((kind, (nx0 + nx1) / 2 / width, (ny0 + ny1) / 2 / height,
                           (nx1 - nx0) / width, (ny1 - ny0) / height))
    return (round(left), round(top), round(left + width), round(top + height)), inside


def write_lists(data):
    """The lists YOLO reads: one text file with photo addresses for each side."""
    data = pathlib.Path(data).resolve()
    lines = {side: [] for side in SIDES}
    for photo, _ in labelled(data):
        lines[side_of(photo)].append(photo.as_posix())
    lines['train'] += [photo.as_posix() for photo in close_ups(data)]
    for side in SIDES:
        (data / f'{side}.txt').write_text('\n'.join(lines[side]) + '\n', encoding='utf-8')
    names = '\n'.join(f'  {n}: {name}' for n, name in enumerate(CLASSES))
    (data / 'data.yaml').write_text(f'path: {json.dumps(data.as_posix())}\ntrain: train.txt\nval: val.txt\n'
                                    f'test: test.txt\nnames:\n{names}\n', encoding='utf-8')
    return data / 'data.yaml'


# ---------- Learning ----------

def next_name(weights):
    taken = [int(re.sub(r'\D', '', f.stem) or 0) for f in pathlib.Path(weights).glob('helmet-v*')]
    return f'helmet-v{max(taken, default=0) + 1}'


def train(data, weights, rounds=100, size=640, batch=8, base='yolov8n.pt', name=None, on_round=None, stop=None,
          **more):
    """Returns the card of the new model. on_round(round, score) is called after each round, stop() during it."""
    os.environ.setdefault('YOLO_OFFLINE', 'true')
    from ultralytics import YOLO

    data, weights = pathlib.Path(data).resolve(), pathlib.Path(weights).resolve()
    problem = what_is_missing(data)
    if problem:
        raise SystemExit(problem)
    weights.mkdir(parents=True, exist_ok=True)
    name, lists, began = name or next_name(weights), write_lists(data), time.time()
    asked = [0.0]

    def look_for_stop(_):
        if stop and time.time() - asked[0] > 2:
            asked[0] = time.time()
            if stop():
                raise Stopped

    def tell(trainer):
        if on_round:
            on_round(trainer.epoch + 1, round(float(trainer.metrics.get('metrics/mAP50(B)', 0)), 4))

    model = YOLO(base if pathlib.Path(base).is_file() else weights / base)
    model.add_callback('on_train_batch_end', look_for_stop)
    model.add_callback('on_fit_epoch_end', tell)
    # patience: the best round is kept, and 20 rounds without a better one end the training early
    model.train(data=str(lists), epochs=rounds, imgsz=size, batch=batch, patience=20, seed=7, plots=False,
                project=str(data / 'runs'), name=name, exist_ok=True, **more)

    best = pathlib.Path(model.trainer.best)
    card = {
        'name': name, 'trained_at': datetime.now(timezone.utc).isoformat(timespec='seconds'), 'size': size,
        'rounds': int(model.trainer.epoch) + 1, 'minutes': round((time.time() - began) / 60),
        'photos': count(data)['sides'], 'sources': sources(data), **measure(best, lists, size),
    }
    without_paths(best, weights / f'{name}.pt')
    (weights / f'{name}.json').write_text(json.dumps(card, indent=1), encoding='utf-8')
    return card


def without_paths(model, copy):
    """YOLO writes the folders of this computer into the model file. They are nobody's business once it is shared."""
    import torch
    kept = torch.load(model, map_location='cpu', weights_only=False)
    kept.pop('git', None)
    nets = [net for net in (kept.get('model'), kept.get('ema')) if net is not None]
    for notes in [kept.get('train_args', {}), *(getattr(net, 'args', {}) for net in nets), *map(vars, nets)]:
        for name, value in notes.items():
            if isinstance(value, (str, pathlib.Path)) and re.search(r'[\\/]', str(value)):
                notes[name] = re.split(r'[\\/]', str(value))[-1]
    torch.save(kept, copy)


def sources(data):
    """Where the photos come from. dataset.py writes it down, so that every set gets its credit."""
    file = pathlib.Path(data) / 'sources.json'
    return json.loads(file.read_text('utf-8')) if file.is_file() else []


# ---------- Measuring ----------

def measure(model, lists, size=640):
    """Scores for each class on the test photos, and what the 'no helmet' cases are worth at each level of certainty."""
    from ultralytics import YOLO
    box = YOLO(model).val(data=str(lists), split='test', imgsz=size, plots=False, verbose=False).box
    counted = _boxes_in(lists)
    rows, curve = [], None
    for i, n in enumerate(box.ap_class_index):
        rows.append({'name': CLASSES[n], 'precision': round(float(box.p[i]), 3), 'recall': round(float(box.r[i]), 3),
                     'map50': round(float(box.ap50[i]), 3), 'boxes': counted[int(n)]})
        if CLASSES[n] == 'no_helmet':
            nearest = [int(abs(box.px - level).argmin()) for level in LEVELS]
            curve = {'sure': LEVELS, 'right': [round(float(box.p_curve[i][k]), 4) for k in nearest],
                     'caught': [round(float(box.r_curve[i][k]), 4) for k in nearest]}
    return {'classes': rows, 'curve': curve}


def _boxes_in(lists):
    boxes = collections.Counter()
    for photo in (pathlib.Path(lists).parent / 'test.txt').read_text('utf-8').split('\n'):
        if photo:
            label = pathlib.Path(photo).parent.parent / 'labels' / f'{pathlib.Path(photo).stem}.txt'
            boxes.update(box[0] for box in boxes_of(label))
    return boxes


if __name__ == '__main__':
    asks = argparse.ArgumentParser(description='Train the helmet model.')
    asks.add_argument('--data', default='data')
    asks.add_argument('--weights', default='weights')
    asks.add_argument('--rounds', type=int, default=100)
    asks.add_argument('--size', type=int, default=640)
    asks.add_argument('--batch', type=int, default=16)
    asks.add_argument('--base', default='yolov8n.pt')
    given = asks.parse_args()
    print(json.dumps(train(given.data, given.weights, given.rounds, given.size, given.batch, given.base), indent=1))
