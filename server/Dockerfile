# The Sentra server: API, detection and plate reading, all on the CPU
FROM python:3.14-slim

# OpenCV needs these two
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
# The second address has PyTorch without the parts for NVIDIA cards, which saves several GB
RUN pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt

COPY . .
RUN SECRET_KEY=only-for-building python manage.py get_models

ENV MEDIA_ROOT=/data/media PYTHONUNBUFFERED=1
RUN useradd --create-home sentra \
 && mkdir -p /data/media livedetection/data \
 && chown -R sentra /data \
 && chown sentra livedetection/data livedetection/weights
USER sentra
EXPOSE 8000

# One process only, because it remembers which rider is which from frame to frame. Its threads answer many people.
CMD ["gunicorn", "server.wsgi", "--bind", "0.0.0.0:8000", "--workers", "1", "--threads", "8", "--timeout", "120", \
     "--worker-tmp-dir", "/dev/shm"]
