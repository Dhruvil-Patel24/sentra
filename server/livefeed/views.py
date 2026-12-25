"""Road cameras: add one, remove one, and look at its newest picture."""
import re

from common import db
from common.web import Problem, api, body, text

from . import watch


@api('GET', 'POST', who='officer')
def cameras(request):
    if request.method == 'POST':
        data = body(request)
        name, place, url = text(data, 'name', 60), text(data, 'place', 80), text(data, 'url', 500)
        if not name:
            raise Problem('Give the camera a name.', field='name')
        if not re.match(r'^(rtsp|https?)://\S+$', url):
            raise Problem('The address should start with rtsp:// or http://.', field='url')
        number = f"CAM-{db.next_number('camera', 1)}"
        db.cameras.insert_one({'camera_id': number, 'name': name, 'place': place, 'url': url, 'created_at': db.now()})
        watch.changed()
        return {'id': number}
    # The address can hold the camera's own password, so it is never sent back
    return {'cameras': watch.cameras()}


@api('DELETE', who='officer')
def camera(request, camera_id):
    if not db.cameras.delete_one({'camera_id': camera_id}).deleted_count:
        raise Problem('This camera is not there any more.', 404, 'not_found')
    watch.changed()
    return {'removed': camera_id}


@api('GET', who='officer')
def look(request, camera_id):
    after = request.GET.get('after', '0')
    seen = watch.newest(camera_id, int(after) if after.isdigit() else 0)
    if not seen:
        raise Problem('No picture has come from this camera.', 503, 'offline')
    return seen
