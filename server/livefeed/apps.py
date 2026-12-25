from django.apps import AppConfig


class LivefeedConfig(AppConfig):
    name = 'livefeed'

    def ready(self):
        from common.apps import serving
        if serving():
            from . import watch
            watch.start()
