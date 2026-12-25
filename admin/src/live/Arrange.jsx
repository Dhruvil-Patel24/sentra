/* How every camera is laid out: the picture on the left, the riders next to it, and the facts below. */
import { Link } from 'react-router-dom';
import { Note, percent } from '@sentra/shared';
import Tracks from './Tracks.jsx';

export default function Arrange({ live, view, model, children }) {
  return (
    <>
      <div className="live">
        <div className="stack tight">{children}</div>
        <Tracks live={live} view={view} />
      </div>
      {model && <Gate model={model} />}
      <Facts live={live} model={model} />
      <p className="sub">
        <strong>Confidence</strong> is how sure the model is about one box at this moment. <strong>Accuracy</strong> is
        how often it was right on photos it had never seen. A box can be 95% sure and still be wrong, so an officer
        checks every case.
      </p>
    </>
  );
}

/** Says so when no case can come out of this page, and why. */
export function Gate({ model }) {
  if (model.opens_cases) return null;
  const name = model.in_use?.name;
  return (
    <Note
      tone="amber"
      icon="alert"
      title={name ? 'The model is below its goal, so no cases are opened' : 'The helmet model is not trained yet'}
    >
      <p>
        {name
          ? `At ${percent(model.sure)} sure, ${percent(model.right)} of its cases were right on the test photos, and it caught ${percent(model.caught)} of the riders without a helmet. The goal is ${percent(model.goal)} right and at least ${percent(model.enough)} caught.`
          : 'The camera finds two-wheelers and faces, but it can’t tell yet whether somebody wears a helmet.'}{' '}
        <Link to="/model">Open Model</Link>
      </p>
    </Note>
  );
}

function Facts({ live: { speed, delay }, model }) {
  const card = model?.in_use;
  const untrained = model ? 'Not trained yet' : '…';
  return (
    <dl className="facts">
      <Fact name="Speed">{speed ? `${speed.toFixed(speed < 10 ? 1 : 0)} frames a second` : 'Not running'}</Fact>
      <Fact name="Delay">{speed ? `${(delay / 1000).toFixed(1)} s` : 'Not running'}</Fact>
      <Fact name="Becomes a case at">8 of 10 frames, {model ? percent(model.sure) : '…'} sure</Fact>
      <Fact name="Model">{card ? card.name : untrained}</Fact>
      <Fact name="Accuracy on test photos">
        <Link to="/model">{card ? `${Math.round(model.right * 100)} of 100 cases right` : untrained}</Link>
      </Fact>
    </dl>
  );
}

const Fact = ({ name, children }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);
