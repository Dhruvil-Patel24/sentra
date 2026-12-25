"""
Settings of the Sentra server.

Everything that differs between computers, and every secret, comes from server/.env.
See .env.example for the list.
"""
import os
import sys
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
TESTING = 'test' in sys.argv
load_dotenv(BASE_DIR / '.env')


def setting(name, default=''):
    return os.environ.get(name, default).strip()


def on(name):
    return setting(name).lower() in ('1', 'true', 'yes', 'on')


def items(name, default=''):
    return [part.strip() for part in setting(name, default).split(',') if part.strip()]


SECRET_KEY = setting('SECRET_KEY') or ('only-for-tests' * 4 if TESTING else '')
if not SECRET_KEY:
    raise ImproperlyConfigured('SECRET_KEY is empty. Copy server/.env.example to server/.env and fill it in.')

DEBUG = on('DEBUG')
DEMO_MODE = on('DEMO_MODE')
ALLOWED_HOSTS = items('ALLOWED_HOSTS', 'localhost,127.0.0.1')

# Only our own two web apps may call the API from a browser
CORS_ALLOWED_ORIGINS = items('CORS_ORIGINS', 'http://localhost:3000,http://localhost:3001')

# All data lives in MongoDB. Django's own database is not used.
MONGO_URI = setting('MONGO_URI', 'mongodb://127.0.0.1:27017/')
MONGO_DB = setting('MONGO_DB', 'sentra') + ('_test' if TESTING else '')
DATABASES = {}

# Uploaded papers and camera pictures. They are only served through signed addresses, see common/media.py
MEDIA_ROOT = Path(setting('MEDIA_ROOT') or BASE_DIR / 'media')
WEIGHTS_DIR = BASE_DIR / 'livedetection' / 'weights'
DATASET_DIR = BASE_DIR / 'livedetection' / 'data'

INSTALLED_APPS = [
    'corsheaders',
    'common',
    'authentication',
    'dashboard',
    'livefeed',
    'livedetection',
    'penalty',
    'documents',
    'userlogin',
    'userdashboard',
    'userviolations',
    'userdisputes',
    'uservehicles',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'server.urls'
WSGI_APPLICATION = 'server.wsgi.application'

if TESTING:
    PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher']  # the real one is slow on purpose

USE_TZ = True
TIME_ZONE = 'Asia/Kolkata'

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {'line': {'format': '%(asctime)s %(levelname)s %(name)s: %(message)s'}},
    'handlers': {'console': {'class': 'logging.StreamHandler', 'formatter': 'line'}},
    'loggers': {'sentra': {'handlers': ['console'], 'level': 'CRITICAL' if TESTING else 'INFO'}},
}
