# Sentra

Sentra watches a live camera for people who ride a two-wheeler without a helmet. It follows each rider from frame to frame, reads the number plate and sends the case to a traffic officer. Only what the officer approves becomes a challan (a traffic fine). The owner of the vehicle sees it in an app of their own, with the photo, and can pay it or dispute it.

**React 19 · Django 5.2 · MongoDB · YOLOv8 · OpenCV · Docker**

<!-- Your own recording goes here: ![The live camera](docs/live.gif) -->

| Officers: a case in Review | Officers: how good the model is |
| --- | --- |
| ![A case with the photo, the boxes, the plate and the buttons to issue or reject](docs/review.png) | ![The scores of the model and the level at which it reports a rider](docs/model.png) |

| Officers: overview | Citizens: challans | Citizens: one challan |
| --- | --- | --- |
| ![Challans, money and trends of the last days](docs/overview.png) | ![The list of challans on a phone](docs/challans.png) | ![A challan with its photo on a phone](docs/challan.png) |

The screenshots show the sample data that comes with the project. Its people are invented and its photos are drawn.

## What it does

**For officers (admin app)**

- **Live camera.** Use a webcam, a road camera (RTSP or HTTP address) or a single photo. Every rider, head and plate gets a box with its confidence, and every rider gets a close-up beside the picture.
- **Review.** The officer sees the photo with and without boxes, corrects the plate and issues or rejects the case. A turban has its own reject reason, because the law exempts Sikhs who wear one.
- **Model page.** Precision and recall on test photos, a slider for how sure the model has to be, and a button that trains a new version with your own photos.
- Challans, disputes, vehicles and papers (RC, insurance, PUC), with search and filters that work in the database.

**For citizens (user app)**

- Sign in with a mobile number and a one-time code. An optional face check can follow. It can be skipped, so it is a convenience and not a second lock.
- See each challan with its photo, pay it, or dispute it with a file as proof.
- Add vehicles and upload their papers.

## How a rider becomes a case

```mermaid
flowchart LR
    camera[Webcam or<br/>road camera] --> find
    subgraph server [Django server]
        find[YOLOv8 finds riders,<br/>heads and plates] --> follow[Each rider is followed:<br/>8 of 10 frames must agree]
        follow --> plate[The plate is read]
    end
    plate --> waiting[(Case in MongoDB)]
    waiting --> officer{Officer<br/>looks at it}
    officer -- rejects --> nothing[Nothing happens]
    officer -- approves --> challan[Challan]
    challan --> owner[Owner pays<br/>or disputes]
    owner -- disputes --> officer
```

- **One class for the vehicle with everybody on it.** Heads and plates only count inside such a `rider` box, so people on foot never become a case. Three heads in one box mean triple riding.
- **One frame is never enough.** A head below 60% shows as "Not sure". A case needs 8 of the last 10 frames, and the level that the officers set.
- **No plate is read without a reason.** Plate reading starts only after several frames against a rider.
- **The model has to earn it.** If fewer than 90 of 100 "no helmet" reports were right on the test photos, the live view still works, but no cases are opened.
- **A plate has to look like a plate.** The reader knows the Indian formats, so `GJO1AB1234` becomes `GJ01AB1234` and "NO ENTRY" is not a plate. Several frames vote on the text too.

## How good is the model?

`helmet-v1` is a YOLOv8n model trained on 505 photos, with 89 more to check it on the way. These are its scores on 104 test photos that it never saw:

| What it looks for | Precision | Recall | mAP50 | Boxes tested |
| --- | ---: | ---: | ---: | ---: |
| Two-wheeler with riders | 91% | 91% | 96% | 88 |
| Helmet | 93% | 93% | 98% | 129 |
| No helmet | 74% | 80% | 82% | 100 |
| Number plate | 89% | 83% | 92% | 29 |

74% is not good enough to report somebody. So a head only counts as "no helmet" when the model is at least 85% sure. At that level **94% of its reports were right, and it caught 45% of the bare heads** in a single photo. Officers can move the level on the Model page and see both numbers change.

What to know about these numbers:

- They are for single photos. The live camera also asks for 8 of 10 frames, which has not been measured on labelled video yet.
- The test is small, and the 85% was chosen by looking at the same test photos. Expect a few points of difference on a new road.
- Open-face helmets are the most common mistake: the model sees the face and sometimes misses the helmet. This is one reason why an officer decides.
- More photos will help the most, above all of bare heads and plates from the road where the camera will stand.

**Number plates:** of 47 plates that were kept aside and that a person could read, 39 (83%) were read without a single mistake. The plate has to be at least 56 pixels wide in the picture.

## Run it

### With Docker

```sh
git clone https://github.com/Dhruvil-Patel24/sentra.git
cd sentra
cp server/.env.example server/.env      # then put a SECRET_KEY into it, the file says how
docker compose up --build

# in a second terminal
docker compose exec server python manage.py create_officer yourname
docker compose exec server python manage.py seed_demo      # sample data, if you want some
```

The citizen app is at <http://localhost:3000> and the admin app at <http://localhost:3001>.

### Without Docker

You need Python 3.12 or newer (tested with 3.14), Node.js 24 and a running MongoDB.

```sh
cd server
python -m venv .venv
.venv\Scripts\activate                  # macOS and Linux: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env                  # macOS and Linux: cp. Then put a SECRET_KEY into it
python manage.py get_models             # models for faces and number plates, about 65 MB, once
python manage.py create_officer yourname
python manage.py seed_demo              # sample data, if you want some
python manage.py runserver
```

In two more terminals, from the main folder:

```sh
npm install                             # once, for both apps
npm run user                            # citizen app, http://localhost:3000
npm run admin                           # admin app, http://localhost:3001
```

There are no migrations to run, because all data is in MongoDB.

### Try it

1. Sign in to the admin app, open **Live camera** and choose **This device**. Browsers allow a webcam only on `localhost` or over HTTPS.
2. Hold a photo of a rider close to the camera, or choose **Check a photo** and upload one.
3. With the sample data loaded, sign in to the citizen app with the mobile number `98765 43210`. The code appears on the page, because no SMS service is connected.

`python manage.py seed_demo --fresh` puts the sample data back to the start, and `--clear` removes it. The command refuses a database that holds real data.

## Train the model yourself

```sh
cd server
python manage.py get_photos             # photos and labels, about 490 MB, no account needed
python manage.py train_model            # writes livedetection/weights/helmet-v2.pt and its scores
```

A GPU makes this many times faster. [notebooks/train_on_colab.ipynb](notebooks/train_on_colab.ipynb) does the same on a free one in Google Colab.

Your own photos help the most. Put them into `server/livedetection/data`:

```text
images/<place>__<name>.jpg
labels/<place>__<name>.txt      one line for each box: class x y width height, all from 0 to 1
```

The classes are 0 rider, 1 helmet, 2 no_helmet and 3 plate. All photos of one place stay together, either for learning or for the test, so the test always shows streets that the model has never seen.

## Project structure

```text
server/                  Django, one app for each job
  common/                sign-in tokens, database, files, fines, plate formats, sample data
  livedetection/         detector, tracking, plate reader, cases, training
  livefeed/              road cameras
  authentication/, dashboard/, penalty/, documents/                              for officers
  userlogin/, userdashboard/, userviolations/, userdisputes/, uservehicles/      for citizens
  tests/
admin/                   React app for officers
user/                    React app for citizens
shared/                  what both apps use: design, charts, camera, API calls
docker/, notebooks/      nginx and image for the web apps, training on Colab
```

## Tests

```sh
cd server && python manage.py test      # needs MongoDB, and uses a database of its own
npm test                                # both apps, from the main folder
```

## What is not real

Sentra is a student project and not connected to any government system.

- **Payments are a demo.** No money moves, and the app says so.
- **There is no SMS service.** In demo mode the sign-in code is shown on the page. A real service goes into [server/userlogin/sms.py](server/userlogin/sms.py).
- **Fines are sample amounts,** taken from news reports and guides about Gujarat. They are all in [server/common/fines.py](server/common/fines.py).
- **Bicycles** are left alone on purpose. The helmet rule is for motorcycles and scooters.

## Credits and licences

| What | By | Licence |
| --- | --- | --- |
| [YOLOv8](https://github.com/ultralytics/ultralytics), detection and training | Ultralytics | AGPL-3.0 |
| [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet), finds faces | OpenCV Zoo | MIT |
| [SFace](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface), compares faces | OpenCV Zoo | Apache 2.0 |
| [PP-OCRv6](https://github.com/PaddlePaddle/PaddleOCR), reads plates, packed by [RapidOCR](https://github.com/RapidAI/RapidOCR) | Baidu, PaddleOCR | Apache 2.0 |
| [Rider, With Helmet, Without Helmet, Number Plate](https://www.kaggle.com/datasets/aneesarom/rider-with-helmet-without-helmet-number-plate), 124 photos | aneesarom | Apache 2.0 |
| [Helmet Detection](https://www.kaggle.com/datasets/andrewmvd/helmet-detection), 574 photos | andrewmvd | CC0 1.0 |

The photos are not part of this repository. The labels in [photo_labels.json](server/livedetection/photo_labels.json) were checked by eye for this project. Sentra itself is published under the [GNU AGPL 3.0](LICENSE), because YOLOv8 asks for it.

## Author

Dhruvil Patel
