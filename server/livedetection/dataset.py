"""
Gets the photos the helmet model learns from.

    python dataset.py --data data          (or: python manage.py get_photos)

They come from two public photo sets on Kaggle, about 490 MB, and no account is needed. The photos are not part of this
project. photo_labels.json is: it says what is in each photo. Every box in it was checked by eye, because the original
labels had mistakes, and the larger set had no riders and no number plates at all.

Own photos can be added to data/images and data/labels at any time, training.py says how. They are left alone here.
"""
import argparse
import collections
import io
import json
import pathlib
import urllib.request
import zipfile

LABELS = pathlib.Path(__file__).with_name('photo_labels.json')
LONGEST = 1280  # pixels. More than the model looks at, and enough to cut a close-up from
CHUNK = 1 << 20


def known():
    return json.loads(LABELS.read_text('utf-8'))


def download(address, file, tell):
    """Into a side file first, so that a broken download is never taken for a complete one."""
    part = file.with_suffix('.part')
    with urllib.request.urlopen(address, timeout=60) as reply, part.open('wb') as out:
        whole, got, told = int(reply.headers.get('Content-Length') or 0), 0, 0
        while piece := reply.read(CHUNK):
            out.write(piece)
            got += len(piece)
            if whole and got * 5 // whole > told:
                told = got * 5 // whole
                tell(f'  {got >> 20} of {whole >> 20} MB')
    if whole and got != whole:
        raise OSError('the connection ended too early')
    part.replace(file)


def unpack(archive, rows, data, names):
    """Takes the photos out of the archive. Returns (how many were stored, how many are missing or changed)."""
    from PIL import Image
    stored = left_out = 0
    with zipfile.ZipFile(archive) as packed:
        inside = {info.filename: info for info in packed.infolist()}
        for _, file, place, check, boxes in rows:
            info = inside.get(file)
            if not info or f'{info.CRC:08x}' != check:  # another photo than the one that was labelled
                left_out += 1
                continue
            picture = Image.open(io.BytesIO(packed.read(info))).convert('RGB')
            picture.thumbnail((LONGEST, LONGEST))
            name = f'{place}__{pathlib.PurePosixPath(file).stem}'
            picture.save(data / 'images' / f'{name}.jpg', quality=92)
            lines = [' '.join(str(value) for value in box) for box in boxes]
            (data / 'labels' / f'{name}.txt').write_text('\n'.join(lines), encoding='utf-8')
            names.append(name)
            stored += 1
    return stored, left_out


def get(data, tell=print, keep=False):
    """Fills data/images, data/labels and data/sources.json. Returns the number of photos."""
    data = pathlib.Path(data)
    for part in ('images', 'labels', 'downloads'):
        (data / part).mkdir(parents=True, exist_ok=True)
    table = known()
    rows = collections.defaultdict(list)
    for row in table['photos']:
        rows[row[0]].append(row)

    names, credits = [], []
    for key, photo_set in table['sets'].items():
        archive = data / 'downloads' / f'{key}.zip'
        if not archive.is_file():
            tell(f"Getting {photo_set['name']} by {photo_set['by']} ({photo_set['megabytes']} MB) ...")
            download(photo_set['download'], archive, tell)
        stored, left_out = unpack(archive, rows[key], data, names)
        tell(f"{stored} photos from {photo_set['name']} are ready."
             + (f' {left_out} are no longer the same and were left out.' if left_out else ''))
        credits.append({**{word: photo_set[word] for word in ('name', 'by', 'licence', 'page')}, 'photos': stored})
        if not keep:
            archive.unlink()
    (data / 'sources.json').write_text(json.dumps(credits, indent=1, ensure_ascii=False), encoding='utf-8')
    return len(names)


if __name__ == '__main__':
    asks = argparse.ArgumentParser(description='Get the photos for the helmet model.')
    asks.add_argument('--data', default='data')
    asks.add_argument('--keep', action='store_true', help='keep the downloaded archives')
    given = asks.parse_args()
    print(get(given.data, keep=given.keep), 'photos are ready.')
