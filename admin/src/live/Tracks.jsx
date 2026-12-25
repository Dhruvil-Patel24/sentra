/* "On screen now": every rider the camera sees, with the face from close by, the confidence and the plate. */
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Bar, Plate, percent } from '@sentra/shared';
import { NAMES, drawCloseup, mainHead } from './draw.js';

const TONES = { none: 'red', helmet: 'green', unsure: 'amber', face: '' };
const MOST = 5;

export default function Tracks({ live: { seen, picture }, view }) {
  const tracks = [...(seen?.tracks || [])].sort((a, b) => b.box[3] - b.box[1] - (a.box[3] - a.box[1])).slice(0, MOST);
  return (
    <section className="stack tight" aria-labelledby="on-screen">
      <h2 id="on-screen">On screen now</h2>
      {tracks.length ? (
        <div className="tracks">
          {tracks.map((track) => (
            <Card key={track.id} track={track} seen={seen} picture={picture} view={view} />
          ))}
        </div>
      ) : (
        <p className="sub">Riders are listed here as soon as the camera sees them.</p>
      )}
    </section>
  );
}

function Card({ track, seen, picture, view: { pick, setPick } }) {
  const face = useRef(null);
  useEffect(() => {
    if (track.heads.length) drawCloseup(face.current, picture, seen.size, track.heads);
  }, [track, seen, picture]);

  const head = mainHead(track.heads);
  const bare = track.heads.filter((h) => h.state === 'none').length;
  const several = track.heads.length > 1 && bare > 0;
  return (
    <div className="track" data-picked={pick === track.id || undefined}>
      <button
        aria-pressed={pick === track.id}
        aria-label={`Show only rider ${track.id}`}
        onClick={() => setPick(pick === track.id ? null : track.id)}
      >
        <canvas ref={face} width="152" height="152" />
      </button>
      <div className="r">
        {head ? (
          <>
            <div className={`l tone-${head.state}`}>
              <span>
                {NAMES[head.state]}
                {several && `, ${bare} of ${track.heads.length}`}
              </span>
              <span>{percent(head.conf)}</span>
            </div>
            <Bar share={head.conf} tone={TONES[head.state]} />
          </>
        ) : (
          <div className="l">Two-wheeler</div>
        )}
        {track.kind === 'rider' && <PlateOf plate={track.plate} />}
        {head && head.state !== 'face' && track.votes > 0 && <Votes track={track} />}
        <span className="small sub">{storyOf(track, seen.model)}</span>
      </div>
    </div>
  );
}

function PlateOf({ plate }) {
  if (plate.text) return <Plate value={plate.text} />;
  const words = { reading: 'Reading plate', unreadable: 'Plate not readable' }[plate.state];
  return <Plate>{words || (plate.box ? 'Plate not read yet' : 'No plate in view')}</Plate>;
}

/** Ten small bars, one for each frame that voted. The coloured ones say "no helmet". */
const Votes = ({ track }) => (
  <span className={`votes ${track.agree ? '' : 'ok'}`} aria-hidden="true">
    {Array.from({ length: 10 }, (_, n) => (
      <i key={n} className={n < (track.agree || track.votes) ? 'y' : n < track.votes ? 'n' : ''} />
    ))}
  </span>
);

/** One sentence about what happens with this rider. */
export function storyOf(track, model) {
  const head = mainHead(track.heads);
  if (!model.name) return head ? 'A face was found. The helmet model is not trained yet.' : 'No face in view yet.';
  if (track.kind === 'person') return 'Not on a two-wheeler, so nothing is saved.';
  if (track.case === 'known') return 'Already reported a moment ago.';
  if (track.case) {
    return (
      <>
        Sent to Review as <Link to={`/review/${track.case}`}>{track.case}</Link>.
      </>
    );
  }
  if (!head) return 'No head in view yet.';
  if (track.state === 'helmet') return 'Helmet on. Nothing is saved.';
  const agree = `${track.agree} of ${track.votes} frames agree`;
  if (track.state === 'none' && !model.opens_cases) return `${agree}. No case, the model is below its goal.`;
  return track.agree ? `${agree}.` : 'No frame says “no helmet”.';
}
