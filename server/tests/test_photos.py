"""Getting the photos for the model, and the close-ups that are cut from them."""
import io
import json
import random
import shutil
import tempfile
import zipfile
import zlib
from pathlib import Path
from unittest.mock import patch

from django.test import SimpleTestCase
from PIL import Image

from livedetection import dataset, training


def jpeg(color, size=(400, 300)):
    out = io.BytesIO()
    Image.new('RGB', size, color).save(out, 'JPEG')
    return out.getvalue()


class Folder(SimpleTestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)

    def names(self, part):
        return sorted(p.name for p in (self.folder / 'data' / part).iterdir())


class PhotoSet(Folder):
    def setUp(self):
        super().setUp()
        photos = {'street/a.jpg': jpeg('red', (2000, 1500)), 'street/b.jpg': jpeg('blue')}
        self.archive = self.folder / 'set.zip'
        with zipfile.ZipFile(self.archive, 'w') as packed:
            for name, data in photos.items():
                packed.writestr(name, data)
        checks = {name: f'{zlib.crc32(data):08x}' for name, data in photos.items()}
        self.table = {
            'sets': {'one': {'name': 'Riders', 'by': 'Somebody', 'licence': 'CC0', 'megabytes': 1, 'page': 'https://x',
                             'download': self.archive.as_uri()}},
            'photos': [['one', 'street/a.jpg', 'p1', checks['street/a.jpg'], [[2, 0.5, 0.2, 0.1, 0.1]]],
                       ['one', 'street/b.jpg', 'p2', '00000000', [[1, 0.5, 0.2, 0.1, 0.1]]],
                       ['one', 'street/gone.jpg', 'p3', '00000000', []]],
        }

    def get(self, **options):
        said = []
        with patch.object(dataset, 'known', return_value=self.table):
            number = dataset.get(self.folder / 'data', tell=said.append, **options)
        return number, ' '.join(said)

    def test_photos_come_with_their_labels_and_a_credit(self):
        number, said = self.get()
        self.assertEqual((number, self.names('images'), self.names('labels')), (1, ['p1__a.jpg'], ['p1__a.txt']))
        self.assertEqual((self.folder / 'data/labels/p1__a.txt').read_text(), '2 0.5 0.2 0.1 0.1')
        with Image.open(self.folder / 'data/images/p1__a.jpg') as picture:
            self.assertEqual(picture.size, (1280, 960))
        self.assertEqual(training.sources(self.folder / 'data'),
                         [{'name': 'Riders', 'by': 'Somebody', 'licence': 'CC0', 'page': 'https://x', 'photos': 1}])
        self.assertEqual(self.names('downloads'), [])
        self.assertTrue(self.archive.exists())

    def test_a_photo_that_was_changed_is_left_out_because_its_labels_would_be_wrong(self):
        self.assertIn('2 are no longer the same and were left out', self.get()[1])

    def test_an_archive_that_is_already_there_is_used(self):
        self.get(keep=True)
        self.assertEqual(self.names('downloads'), ['one.zip'])
        self.table['sets']['one']['download'] = 'file:///nothing/here.zip'
        self.assertEqual(self.get()[0], 1)

    def test_a_broken_download_is_never_taken_for_a_complete_one(self):
        class Reply(io.BytesIO):
            headers = {'Content-Length': '1000'}

        with patch('urllib.request.urlopen', return_value=Reply(b'only the start')), self.assertRaises(OSError):
            dataset.download('https://x', self.folder / 'set2.zip', print)
        self.assertFalse((self.folder / 'set2.zip').exists())

    def test_the_real_table_is_in_order(self):
        table = dataset.known()
        self.assertEqual([words.split(':')[0] for words in table['classes']], list(training.CLASSES))
        names = [f'{place}__{Path(file).stem}' for _, file, place, _, _ in table['photos']]
        self.assertEqual(len(names), len(set(names)))
        for key, _, _, check, boxes in table['photos']:
            self.assertIn(key, table['sets'])
            self.assertRegex(check, r'^[0-9a-f]{8}$')
            for kind, x, y, width, height in boxes:
                self.assertIn(kind, range(len(training.CLASSES)))
                self.assertTrue(min(width, height) > 0 and x - width / 2 > -0.01 and x + width / 2 < 1.01
                                and y - height / 2 > -0.01 and y + height / 2 < 1.01, (names, boxes))
        for photo_set in table['sets'].values():
            self.assertTrue(photo_set['licence'] and photo_set['by'] and photo_set['page'].startswith('https://'))


class CloseUps(Folder):
    HEAD = (2, 0.5, 0.2, 0.1, 0.2)

    def cut(self, boxes, size=(1000, 800), head=None, share=0.4):
        return training.cut_near(size, boxes, head or self.HEAD, share, random.Random(1))

    def test_the_head_fills_the_wanted_share_and_boxes_stay_inside(self):
        rider, far = (0, 0.5, 0.35, 0.3, 0.5), (1, 0.95, 0.9, 0.05, 0.05)
        (left, top, right, bottom), inside = self.cut([self.HEAD, rider, far])
        self.assertTrue(0 <= left < right <= 1000 and 0 <= top < bottom <= 800)
        head = next(box for box in inside if box[0] == 2)
        self.assertAlmostEqual(head[4], 0.4, places=2)
        self.assertNotIn(1, [box[0] for box in inside])
        for _, x, y, width, height in inside:
            self.assertTrue(x - width / 2 > -0.001 and x + width / 2 < 1.001)
            self.assertTrue(y - height / 2 > -0.001 and y + height / 2 < 1.001)

    def test_no_close_up_when_the_head_is_too_small_or_large_already(self):
        self.assertIsNone(self.cut([], head=(2, 0.5, 0.2, 0.02, 0.04)))
        self.assertIsNone(self.cut([], head=(2, 0.5, 0.4, 0.4, 0.6)))

    def test_a_rider_is_either_in_the_picture_or_not(self):
        shares = [self.cut([self.HEAD, (0, 0.5, y / 100, 0.3, 0.7)]) for y in range(30, 90, 3)]
        self.assertIn(None, shares)  # some would show half a rider
        for cut in filter(None, shares):
            for box in cut[1]:
                self.assertGreater(box[4], 0)

    def test_only_learning_photos_are_cut_and_always_in_the_same_way(self):
        data = self.folder / 'data'
        for part in ('images', 'labels'):
            (data / part).mkdir(parents=True)
        sides = {}
        for n in range(20):
            photo = data / 'images' / f'place{n}__x.jpg'
            photo.write_bytes(jpeg('grey', (1000, 800)))
            (data / 'labels' / f'place{n}__x.txt').write_text('2 0.5 0.3 0.1 0.2', 'utf-8')
            sides[photo.name] = training.side_of(photo)
        self.assertEqual(set(sides.values()), set(training.SIDES))
        made = training.close_ups(data)
        self.assertEqual({p.name for p in made}, {name for name, side in sides.items() if side == 'train'})
        first = {p.name: p.read_bytes() for p in made}
        self.assertEqual({p.name: p.read_bytes() for p in training.close_ups(data)}, first)

        training.write_lists(data)
        for side in ('val', 'test'):
            self.assertNotIn('/near/', (data / f'{side}.txt').read_text('utf-8'))
        self.assertEqual((data / 'train.txt').read_text('utf-8').count('/near/'), len(made))
        self.assertEqual(sum(training.count(data)['sides'].values()), 20)  # close-ups are not counted as photos


class Labels(SimpleTestCase):
    def test_the_file_is_small_enough_for_git(self):
        self.assertLess(dataset.LABELS.stat().st_size, 300_000)
        self.assertEqual(set(json.loads(dataset.LABELS.read_text('utf-8'))), {'about', 'classes', 'sets', 'photos'})
