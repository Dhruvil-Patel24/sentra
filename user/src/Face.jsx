/*
 * The face in front of the camera. The server finds it and says how sure it is, and the box is drawn over the video.
 *   FaceCheck   after the code: is this the same person? It keeps looking until it is, and can always be skipped.
 *   FaceSetup   in the profile: one picture is turned into 128 numbers and thrown away.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bar, Page, call, formOf, openCamera, percent, snap, useAction } from '@sentra/shared';

const WIDEST = 640; // more pixels don't make the comparison better
const TRIES = 25;
const NOT_YET = ['no_face', 'many_faces']; // these get better when the person moves

function useFaceCamera() {
  const video = useRef(null);
  const [state, setState] = useState('starting'); // starting, on, failed
  const [reason, setReason] = useState('');
  const [canvas] = useState(() => document.createElement('canvas'));

  useEffect(() => {
    const end = new AbortController();
    const wishes = { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } };
    openCamera(video.current, wishes, end.signal).then(
      () => end.signal.aborted || setState('on'),
      (error) => {
        if (end.signal.aborted) return;
        setReason(error.message);
        setState('failed');
      },
    );
    return () => end.abort();
  }, []);

  const take = useCallback(() => snap(video.current, canvas, WIDEST), [canvas]);
  return { video, state, reason, take };
}

/** The video like a mirror. face: what the server found, {size, box: [x, y, w, h], score}. */
function Mirror({ camera: { video, state, reason }, face }) {
  const [wide, high] = face?.size || [4, 3];
  const share = (n, whole) => `${(n / whole) * 100}%`;
  return (
    <>
      {state === 'failed' && <p className="facemsg">{reason}</p>}
      <div className="shot" hidden={state === 'failed'}>
        <span className="crop" style={{ aspectRatio: `${wide} / ${high}` }}>
          <video ref={video} playsInline muted aria-label="Your camera" />
          {face && (
            <span
              className="mark helmet"
              style={{
                left: share(wide - face.box[0] - face.box[2], wide),
                top: share(face.box[1], high),
                width: share(face.box[2], wide),
                height: share(face.box[3], high),
              }}
            >
              <b>Face {percent(face.score)}</b>
            </span>
          )}
        </span>
      </div>
    </>
  );
}

export function FaceCheck({ onDone }) {
  const camera = useFaceCamera();
  const [face, setFace] = useState(null);
  const [words, setWords] = useState('Hold still for a moment.');
  const [looking, setLooking] = useState(true);
  const { video, state, take } = camera;

  useEffect(() => {
    if (state !== 'on' || !looking) return undefined;
    const end = new AbortController();
    (async () => {
      for (let tries = 0; tries < TRIES; tries++) {
        try {
          const form = formOf({ file: await take() });
          const answer = await call('userlogin/face-login/', { form, signal: end.signal });
          if (end.signal.aborted) return;
          setFace(answer);
          setWords(`${percent(answer.needed)} or more is needed.`);
          if (answer.same) {
            video.current.pause();
            return;
          }
        } catch (problem) {
          if (end.signal.aborted) return;
          setFace(null);
          setWords(problem.message);
          if (!NOT_YET.includes(problem.code)) break;
        }
        await new Promise((done) => setTimeout(done, 500));
        if (end.signal.aborted) return;
      }
      setLooking(false);
    })();
    return () => end.abort();
  }, [state, looking, take, video]);

  const same = Boolean(face?.same);
  return (
    <main className="login">
      <Page name="Face check">
        <h1>{same ? 'It’s you' : 'Look at the camera'}</h1>
        <Mirror camera={camera} face={face} />
        {state !== 'failed' && (
          <div className="stack tight">
            <div className="row between">
              <b role="status">
                {same ? 'Same person' : looking ? 'Checking…' : face ? 'Not the same person' : 'The check has stopped'}
              </b>
              <b>{face && percent(face.likeness)}</b>
            </div>
            <Bar share={face?.likeness || 0} tone={same ? 'thick green' : 'thick'} />
            <p className="sub small">{words}</p>
          </div>
        )}
        <div className="stack tight">
          {same && (
            <button className="btn full" onClick={onDone} autoFocus>
              Continue
            </button>
          )}
          {!looking && !same && (
            <button className="btn full" onClick={() => setLooking(true)}>
              Try again
            </button>
          )}
          {!same && (
            <button className="btn quiet full" onClick={onDone}>
              Skip, the code is enough
            </button>
          )}
        </div>
      </Page>
    </main>
  );
}

export function FaceSetup({ onSaved, onClose }) {
  const camera = useFaceCamera();
  const [face, setFace] = useState(null);
  const [save, { busy, error }] = useAction(async () => {
    setFace(await call('userlogin/update-face/', { form: formOf({ file: await camera.take() }) }));
    camera.video.current?.pause();
    onSaved();
  });
  return (
    <>
      <p>Look straight at the camera, with light on your face.</p>
      <Mirror camera={camera} face={face} />
      {error && (
        <p className="err" role="alert">
          {error.message}
        </p>
      )}
      {face ? (
        <>
          <p role="status">
            <b>The face check is on.</b> Your photo is not kept, only 128 numbers.
          </p>
          <button className="btn full" onClick={onClose} autoFocus>
            Done
          </button>
        </>
      ) : (
        <div className="row">
          <button className="btn" disabled={busy || camera.state !== 'on'} onClick={save}>
            {busy ? 'One moment…' : 'Use this picture'}
          </button>
          <button className="btn quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      )}
    </>
  );
}
