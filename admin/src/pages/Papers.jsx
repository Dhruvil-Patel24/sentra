/*
 * Papers that citizens have sent. Accepting the RC also confirms that the vehicle is theirs,
 * and only from then on do they see its challans.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Empty,
  Field,
  Page,
  Plate,
  Show,
  call,
  day,
  file,
  lower,
  prettyPlate,
  useAction,
  useApi,
  usePause,
  useToast,
  when,
} from '@sentra/shared';
import { useStats } from '../Layout.jsx';

const keyOf = (paper) => paper.vehicle_id + paper.kind;

export default function Papers() {
  const papers = useApi('documents/waiting/', { every: 20000 });
  const stats = useStats();
  const [params] = useSearchParams();
  const [picked, setPicked] = useState(params.get('paper'));
  const pause = usePause();
  const done = async () => {
    pause.decided();
    setPicked(null);
    stats.reload();
    await papers.reload();
  };
  return (
    <Page title="Papers to check" back={{ to: '/vehicles', children: 'All vehicles' }}>
      <Show of={papers}>
        {({ papers: list }) => {
          if (!list.length) {
            return (
              <Empty icon="check" title="No papers to check">
                When a citizen sends an RC, insurance or PUC paper, it appears here.
              </Empty>
            );
          }
          const chosen = list.find((paper) => keyOf(paper) === picked) || list[0];
          return (
            <div className="duo">
              <div className="queue" role="group" aria-label="Papers waiting">
                {list.map((paper) => (
                  <button
                    key={keyOf(paper)}
                    className="plain"
                    aria-current={paper === chosen || undefined}
                    onClick={() => setPicked(keyOf(paper))}
                  >
                    <b>
                      {paper.name}, {prettyPlate(paper.plate)}
                    </b>
                    <span>
                      {paper.owner}, {lower(when(paper.sent_at))}
                    </span>
                  </button>
                ))}
              </div>
              <Paper key={keyOf(chosen)} paper={chosen} pause={pause} onDone={done} />
            </div>
          );
        }}
      </Show>
    </Page>
  );
}

function Paper({ paper, pause, onDone }) {
  const toast = useToast();
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const [decide, { busy, error, clear }] = useAction(async (ok) => {
    if (pause.tooSoon()) return;
    await call('documents/check/', { json: { vehicle_id: paper.vehicle_id, kind: paper.kind, ok, reason } });
    toast(
      ok ? `The ${paper.name} paper is accepted.` : `The ${paper.name} paper is sent back. The owner has your reason.`,
    );
    await onDone();
  });
  return (
    <div className="case">
      <Sheet address={file(paper.file)} name={paper.name} />
      <div className="stack">
        <Plate value={paper.plate} big />
        <dl className="kv">
          <div>
            <dt>Paper</dt>
            <dd>{paper.name}</dd>
          </div>
          <div>
            <dt>Owner</dt>
            <dd>{paper.owner}</dd>
          </div>
          <div>
            <dt>Vehicle</dt>
            <dd>{paper.vehicle_type}</dd>
          </div>
          <div>
            <dt>Valid until</dt>
            <dd>{day(paper.expires_at)}</dd>
          </div>
        </dl>
        <p className="note">
          The owner typed the date. Compare it with the paper.
          {paper.kind === 'rc' &&
            !paper.confirmed &&
            ` Compare the name and the plate too: accepting this RC confirms that the vehicle belongs to ${paper.owner}.`}
        </p>
        {refusing ? (
          <form
            className="stack"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              decide(false);
            }}
          >
            <Field
              as="textarea"
              label="What is wrong with it?"
              placeholder="For example: the date can’t be read"
              value={reason}
              maxLength={300}
              autoFocus
              onChange={(event) => {
                setReason(event.target.value);
                clear();
              }}
              error={error?.message}
            />
            <button className="btn full" disabled={busy}>
              Send it back
            </button>
            <button type="button" className="btn quiet full" onClick={() => setRefusing(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <div className="stack tight">
            <button className="btn full" disabled={busy} onClick={() => decide(true)}>
              Accept
            </button>
            <button className="btn quiet full" onClick={() => setRefusing(true)}>
              Something is wrong
            </button>
            {error && (
              <p className="err" role="alert">
                {error.message}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** A picture is shown here, a PDF is opened by the browser. */
function Sheet({ address, name }) {
  const [picture, setPicture] = useState(true);
  if (!address) return <p className="note">There is no file with this paper.</p>;
  return (
    <a className="sheet" href={address} target="_blank" rel="noreferrer">
      {picture && <img src={address} alt={`${name} paper as it was sent`} onError={() => setPicture(false)} />}
      <span>{picture ? 'Open it in its full size' : `Open the ${name} paper (PDF)`}</span>
    </a>
  );
}
