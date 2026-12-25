/* Live camera: road cameras, the camera of this device, or one photo. */
import { useEffect, useState } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import { Empty, Failed, Icon, Loading, Note, Page, useApi } from '@sentra/shared';
import { useStats } from '../Layout.jsx';
import AddCamera from '../live/AddCamera.jsx';
import Photo from '../live/Photo.jsx';
import RoadCamera from '../live/RoadCamera.jsx';
import { useView } from '../live/Screen.jsx';
import Webcam from '../live/Webcam.jsx';

export default function Live() {
  const { source } = useParams();
  const cameras = useApi('livefeed/cameras/', { every: 10000 });
  const model = useApi('livedetection/model/');
  const stats = useStats();
  const view = useView();
  const [adding, setAdding] = useState(false);

  const roads = cameras.data?.cameras || [];
  const ready = cameras.data || cameras.error;
  // Chosen once. A camera that comes or goes later must not take the picture away.
  const [first, setFirst] = useState(null);
  if (!first && ready) setFirst(roads.find((camera) => camera.on)?.id || 'webcam');
  const chosen = source || first;
  const road = roads.find((camera) => camera.id === chosen);
  const shared = { view, model: model.data };
  const { setPick } = view;
  useEffect(() => setPick(null), [chosen, setPick]);

  return (
    <Page
      title="Live camera"
      action={
        <Link className="link" to="/review">
          <Icon name="review" />
          Open Review
        </Link>
      }
    >
      <nav className="cams" aria-label="Camera">
        {roads.map((camera) => (
          <Source key={camera.id} to={camera.id} chosen={chosen} name={camera.name}>
            {camera.on ? camera.place || 'Live' : 'Offline'}
          </Source>
        ))}
        <Source to="webcam" chosen={chosen} name="This device">
          Your own camera
        </Source>
        <Source to="photo" chosen={chosen} name="Check a photo">
          Upload one picture
        </Source>
        <button className="add" onClick={() => setAdding(true)}>
          <Icon name="plus" />
          Add a camera
        </button>
      </nav>
      {cameras.error && <Failed error={cameras.error} onRetry={cameras.reload} />}
      {model.error && <Failed error={model.error} onRetry={model.reload} />}
      {model.data?.reads_plates === false && (
        <Note tone="amber" icon="alert" title="Number plates are not read">
          <p>The server lacks the models for it. Run there: python manage.py get_models</p>
        </Note>
      )}
      {chosen === 'webcam' ? (
        <Webcam {...shared} />
      ) : chosen === 'photo' ? (
        <Photo {...shared} onSent={stats.reload} />
      ) : road ? (
        <RoadCamera key={road.id} camera={road} {...shared} onRemoved={cameras.reload} />
      ) : ready ? (
        <Empty icon="live" title="This camera is not there any more">
          Choose another one above.
        </Empty>
      ) : (
        <Loading />
      )}
      {adding && <AddCamera onClose={() => setAdding(false)} onAdded={cameras.reload} />}
    </Page>
  );
}

const Source = ({ to, chosen, name, children }) => (
  <NavLink to={`/live/${to}`} aria-current={to === chosen ? 'page' : undefined}>
    <b>{name}</b>
    <span>{children}</span>
  </NavLink>
);
