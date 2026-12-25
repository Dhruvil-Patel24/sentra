/* The camera of this device. Its frames go to the server, and the boxes that come back are drawn over the video. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, call, clock, formOf, openCamera, snap } from '@sentra/shared';
import Arrange from './Arrange.jsx';
import { NoPicture, Screen } from './Screen.jsx';
import { useStream } from './useStream.js';

const IDLE = { seen: null, picture: null, delay: 0, speed: 0 };
const WIDEST = 1280; // of the frames that are sent. Plates further away need the pixels.

export default function Webcam({ view, model }) {
  const video = useRef(null);
  const camera = useRef(null); // ends the one that is open now
  const [state, setState] = useState('off'); // off, starting, on, paused
  const [reason, setReason] = useState('');
  const [cameras, setCameras] = useState([]);
  const [chosen, setChosen] = useState('');

  // Every open page is a camera of its own for the server. Two pictures take turns: while one is on its way,
  // the other still shows what the last boxes belong to.
  const [{ name, pictures }] = useState(() => ({
    name: `webcam-${Math.random().toString(36).slice(2, 10)}`,
    pictures: [0, 1].map(() => document.createElement('canvas')),
  }));
  const turn = useRef(0);

  const look = useCallback(
    async (signal) => {
      const picture = pictures[turn.current++ % 2];
      const frame = await snap(video.current, picture, WIDEST);
      const began = performance.now();
      const seen = await call('livedetection/frame/', { form: formOf({ camera: name, frame }), signal });
      return { seen, picture, delay: performance.now() - began };
    },
    [name, pictures],
  );
  const live = useStream(look, state === 'on');

  const stop = useCallback(() => {
    camera.current?.abort();
    setState('off');
  }, []);
  useEffect(() => stop, [stop]);

  async function start(deviceId = chosen) {
    stop();
    const end = new AbortController();
    camera.current = end;
    setReason('');
    setState('starting');
    const wishes = {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
    };
    try {
      const stream = await openCamera(video.current, wishes, end.signal);
      stream.getVideoTracks()[0].onended = stop; // unplugged, or blocked from the address bar
    } catch (error) {
      if (end.signal.aborted) return;
      stop();
      setReason(error.message);
      return;
    }
    setState('on');
    const all = await navigator.mediaDevices.enumerateDevices();
    setCameras(all.filter((device) => device.kind === 'videoinput'));
  }

  const pause = () => {
    if (state === 'on') video.current.pause();
    else video.current.play();
    setState(state === 'on' ? 'paused' : 'on');
  };

  const running = state === 'on' || state === 'paused';
  return (
    <Arrange live={running ? live : IDLE} view={view} model={model}>
      {!running && (
        <NoPicture
          action={
            <button className="btn" disabled={state === 'starting'} onClick={() => start()}>
              {state === 'starting' ? 'Starting…' : 'Start camera'}
            </button>
          }
        >
          {reason || 'Point this device’s camera at a two-wheeler, or at yourself with and without a helmet.'}
        </NoPicture>
      )}
      <div hidden={!running}>
        <Screen video={video} seen={live.seen} view={view}>
          <span className={`on ${state === 'paused' || live.problem ? 'still' : ''}`}>
            {state === 'paused'
              ? 'Paused'
              : live.problem
                ? live.problem.message
                : `Live, this device, ${clock(Date.now())}`}
          </span>
        </Screen>
        <div className="row">
          <button className="btn quiet" onClick={pause}>
            <Icon name={state === 'on' ? 'pause' : 'play'} />
            {state === 'on' ? 'Pause' : 'Play'}
          </button>
          <button className="btn quiet" onClick={stop}>
            Turn camera off
          </button>
          {cameras.length > 1 && (
            <select
              className="input auto"
              aria-label="Camera"
              value={chosen}
              onChange={(event) => {
                setChosen(event.target.value);
                start(event.target.value);
              }}
            >
              {!chosen && <option value="">Another camera…</option>}
              {cameras.map((device, n) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label || `Camera ${n + 1}`}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
    </Arrange>
  );
}
