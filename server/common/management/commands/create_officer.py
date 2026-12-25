import getpass

from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError

from common import db


class Command(BaseCommand):
    help = 'Creates an account for the admin app, or gives an existing one a new password.'

    def add_arguments(self, parser):
        parser.add_argument('username')
        parser.add_argument('--name', default='', help='shown in the app')
        parser.add_argument('--password', help='for scripts only. Without it you are asked, and it stays out of the '
                                               'history of your terminal.')

    def handle(self, *args, username, name, password, **options):
        username = username.strip().lower()
        if not username:
            raise CommandError('Give the officer ID.')
        if password is None:
            password = getpass.getpass('Password (at least 8 characters): ')
            if password != getpass.getpass('The same again: '):
                raise CommandError('The two passwords are not the same.')
        if len(password) < 8:
            raise CommandError('Use at least 8 characters.')
        done = db.officers.update_one({'username': username}, {
            '$set': {'password': make_password(password), 'name': name or username},
            '$setOnInsert': {'created_at': db.now()}}, upsert=True)
        what = 'created' if done.upserted_id else 'has a new password'
        self.stdout.write(self.style.SUCCESS(f'Officer {username} {what}.'))
