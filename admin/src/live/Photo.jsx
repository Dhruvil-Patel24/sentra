/* One photo instead of a camera. It has no other frames to agree with it, so an officer decides whether it is a case. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, Empty, Plate, call, formOf, missing, percent, useAction, useToast } from '@sentra/shared';
import { Gate } from './Arrange.jsx';
import { NAMES, mainHead } from './draw.js';
import { NoPicture, Screen } from './Screen.jsx';

const LARGEST = 10 * 1024 * 1024;
const TONES = { none: 'red', helmet: 'green', unsure: 'amber', face: '' };
const OFFENCES = { no_helmet: 'no helmet', triple_riding: 'three or more on a two-wheeler' };

export default function Photo({ view, model, onSent }) {
  const toast = useToast();
  const [photo, setPhoto] = useState(null); // { file, picture, seen, sent }
  const [check, checking] = useAction(async (file) => {
    setPhoto(null);
    const picture = await open(file);
    if (!picture) throw missing('That file can’t be used. Choose a JPG or PNG of up to 10 MB.');
    const reply = await call('livedetection/photo/', { form: formOf({ file }) });
    setPhoto({ file, picture, reply, seen: { size: reply.size, tracks: tracksOf(reply), model: reply.model } });
  });
  const [send, sending] = useAction(async () => {
    const { sent } = await call('livedetection/photo/', { form: formOf({ file: photo.file, send: 1 }) });
    setPhoto((now) => (now?.file === photo.file ? { ...now, sent } : now)); // unless another one was chosen
    onSent();
    if (sent.length) toast(`${sent.join(', ')} sent to Review.`, { link: [`/review/${sent[0]}`, 'Open'] });
    else toast('This vehicle was already reported a moment ago.');
  });
  useEffect(() => () => URL.revokeObjectURL(photo?.picture.src), [photo?.picture]);

  const choose = (words, quiet) => (
    <label className={`btn ${quiet ? 'quiet' : ''}`}>
      {words}
      <input
        className="vh"
        type="file"
        accept="image/jpeg,image/png"
        onChange={(event) => {
          if (event.target.files[0]) check(event.target.files[0]);
          event.target.value = '';
        }}
      />
    </label>
  );
  const broken = photo?.reply.riders.filter((rider) => rider.offences.length).length || 0;

  return (
    <>
      <div className="live">
        <div className="stack tight">
          {photo ? (
            <Screen picture={photo.picture} seen={photo.seen} view={view} />
          ) : (
            <NoPicture action={!checking.busy && choose('Choose a photo')}>
              {checking.busy
                ? 'Looking at the photo…'
                : checking.error?.message || 'Check one photo for riders without a helmet. JPG or PNG, up to 10 MB.'}
            </NoPicture>
          )}
          {photo && (
            <div className="row">
              {photo.reply.can_send && !photo.sent && (
                <button className="btn" disabled={sending.busy} onClick={send}>
                  {sending.busy ? 'Sending…' : `Send ${broken === 1 ? 'this rider' : `${broken} riders`} to Review`}
                </button>
              )}
              {choose('Choose another photo', true)}
              {sending.error && <p className="err">{sending.error.message}</p>}
            </div>
          )}
        </div>
        <Found photo={photo} />
      </div>
      {model && <Gate model={model} />}
    </>
  );
}

async function open(file) {
  if (!/^image\/(jpeg|png)$/.test(file.type) || file.size > LARGEST) return null;
  const picture = new Image();
  picture.src = URL.createObjectURL(file);
  return picture.decode().then(
    () => picture,
    () => null,
  );
}

/** The reply for a photo in the form that the live view draws. */
export const tracksOf = ({ riders, people }) => [
  ...riders.map((rider, n) => ({
    ...rider,
    id: n + 1,
    kind: 'rider',
  })),
  ...people.map((head, n) => ({
    id: riders.length + n + 1,
    kind: 'person',
    box: head.box,
    conf: head.conf,
    heads: [head],
  })),
];

function Found({ photo }) {
  if (!photo) return <div />;
  const { tracks } = photo.seen;
  if (!tracks.length) {
    return (
      <Empty icon="photo" title="Nobody found">
        There is no two-wheeler and no face in this photo that the model can see.
      </Empty>
    );
  }
  return (
    <section className="stack tight" aria-labelledby="in-photo">
      <h2 id="in-photo">In this photo</h2>
      <ul className="tracks">
        {tracks.map((track) => {
          const head = mainHead(track.heads);
          const offences = track.offences || [];
          return (
            <li key={track.id} className="found">
              <div className={`l ${head ? `tone-${head.state}` : ''}`}>
                <span>
                  {track.kind === 'rider' ? `#${track.id} ` : ''}
                  {head ? NAMES[head.state] : 'Two-wheeler, no head in view'}
                </span>
                {head && <span>{percent(head.conf)}</span>}
              </div>
              {head && <Bar share={head.conf} tone={TONES[head.state]} />}
              {track.plate?.text && <Plate value={track.plate.text} />}
              <span className="small sub">
                {track.kind === 'person'
                  ? 'Not on a two-wheeler.'
                  : offences.length
                    ? `Offence: ${offences.map((o) => OFFENCES[o]).join(', ')}.`
                    : 'No offence found.'}
              </span>
            </li>
          );
        })}
      </ul>
      {photo.sent?.length > 0 && (
        <p>
          Sent to Review: <Link to={`/review/${photo.sent[0]}`}>{photo.sent.join(', ')}</Link>
        </p>
      )}
    </section>
  );
}
