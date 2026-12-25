/* A road camera. The server watches it, also when nobody looks. This page shows the newest picture with its boxes. */
import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, Icon, call, clock, lower, useAction, useToast, when } from '@sentra/shared';
import Arrange from './Arrange.jsx';
import { NoPicture, Screen } from './Screen.jsx';
import { useStream } from './useStream.js';

export default function RoadCamera({ camera, view, model, onRemoved }) {
  const number = useRef(0);
  const [running, setRunning] = useState(true);
  const [asking, setAsking] = useState(false);

  const look = useCallback(
    async (signal) => {
      const seen = await call(`livefeed/cameras/${camera.id}/look/?after=${number.current}`, { signal });
      number.current = seen.number;
      const picture = new Image();
      picture.src = seen.picture;
      await picture.decode();
      return { seen, picture, delay: seen.took };
    },
    [camera.id],
  );
  const live = useStream(look, running);

  return (
    <Arrange live={live} view={view} model={model}>
      {live.seen ? (
        <Screen picture={live.picture} seen={live.seen} view={view}>
          <span className={`on ${running && !live.problem ? '' : 'still'}`}>
            {!running ? 'Paused' : live.problem ? 'No new picture' : `Live, ${camera.name}, ${clock(Date.now())}`}
          </span>
        </Screen>
      ) : (
        <NoPicture>
          {live.problem ? whyNot(live.problem, camera) : `Waiting for a picture from ${camera.name}…`}
        </NoPicture>
      )}
      <div className="row">
        {live.seen && (
          <button className="btn quiet" onClick={() => setRunning(!running)}>
            <Icon name={running ? 'pause' : 'play'} />
            {running ? 'Pause' : 'Play'}
          </button>
        )}
        <button className="link" onClick={() => setAsking(true)}>
          Remove this camera
        </button>
      </div>
      {asking && <Remove camera={camera} onClose={() => setAsking(false)} onRemoved={onRemoved} />}
    </Arrange>
  );
}

function whyNot(problem, camera) {
  if (problem.code !== 'offline') return problem.message;
  const since = camera.last_seen ? ` since ${lower(when(camera.last_seen))}` : ' yet';
  return `No picture from ${camera.name}${since}. Check its power, network and address. The server keeps trying.`;
}

function Remove({ camera, onClose, onRemoved }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [remove, { busy, error }] = useAction(async () => {
    await call(`livefeed/cameras/${camera.id}/`, { method: 'DELETE' });
    await onRemoved();
    navigate('/live');
    toast(`${camera.name} is removed.`);
  });
  return (
    <Dialog title={`Remove ${camera.name}?`} onClose={onClose}>
      <p>The server stops watching this camera. Cases and challans that came from it stay.</p>
      {error && <p className="err">{error.message}</p>}
      <div className="row">
        <button className="btn" disabled={busy} onClick={remove}>
          Remove camera
        </button>
        <button className="btn quiet" onClick={onClose}>
          Keep it
        </button>
      </div>
    </Dialog>
  );
}
