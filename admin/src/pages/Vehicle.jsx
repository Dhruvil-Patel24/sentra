/* One vehicle: its owner, its papers and its challans. */
import { Link, useParams } from 'react-router-dom';
import {
  Empty,
  PAPERS,
  Page,
  PaperState,
  Plate,
  Show,
  StatusChip,
  Thumb,
  call,
  dayName,
  file,
  money,
  needsCare,
  prettyPlate,
  useAction,
  useApi,
  useToast,
} from '@sentra/shared';

export default function Vehicle() {
  const { plate } = useParams();
  return <Details key={plate} plate={plate} />;
}

function Details({ plate }) {
  const vehicle = useApi(`documents/vehicle/${encodeURIComponent(plate)}/`);
  const page = { name: prettyPlate(plate), back: { to: '/vehicles', children: 'All vehicles' } };
  if (vehicle.error?.code === 'not_found') {
    return (
      <Page {...page}>
        <Empty icon="vehicles" title={`No record for ${prettyPlate(plate)}`}>
          Sentra only knows vehicles that their owners have added. Look this one up in the official register.
        </Empty>
      </Page>
    );
  }
  return (
    <Page {...page}>
      <Show of={vehicle}>
        {(v) => (
          <div className="two">
            <section className="stack">
              <h1 className="mark-logo">
                <Plate value={v.plate} big />
              </h1>
              <dl className="kv">
                <div>
                  <dt>Owner</dt>
                  <dd>{v.owner}</dd>
                </div>
                <div>
                  <dt>Vehicle</dt>
                  <dd>{v.vehicle_type}</dd>
                </div>
                {PAPERS.map(([kind, name]) => (
                  <div key={kind}>
                    <dt>{name}</dt>
                    <dd>
                      <PaperState paper={v.papers[kind]} />
                      <PaperLinks vehicle={v} kind={kind} name={name} />
                    </dd>
                  </div>
                ))}
              </dl>
              {!v.confirmed && (
                <p className="note amber">
                  The owner has added this vehicle, but nobody has checked its RC yet. Until then the owner doesn’t see
                  its challans.
                </p>
              )}
            </section>
            <section className="stack tight">
              <h2>Challans</h2>
              {v.challans.length ? (
                v.challans.map((c) => (
                  <Link key={c.id} className="ch" to={`/challans/${c.id}`}>
                    <Thumb photo={c.photo} size={68} />
                    <span>
                      <b>{c.title}</b>
                      <br />
                      <span className="sub small">
                        {c.id}, {dayName(c.seen_at)}
                      </span>
                    </span>
                    <span className="amt">
                      {money(c.amounts.total)}
                      <StatusChip status={c.status} />
                    </span>
                  </Link>
                ))
              ) : (
                <p className="sub">No challans for this vehicle.</p>
              )}
            </section>
          </div>
        )}
      </Show>
    </Page>
  );
}

/** Open the paper, check it, or ask the owner for a new one: whatever fits its state. */
function PaperLinks({ vehicle, kind, name }) {
  const toast = useToast();
  const paper = vehicle.papers[kind];
  const [ask, { busy, error }] = useAction(async () => {
    await call('documents/send-notice/', { json: { vehicle_id: vehicle.vehicle_id, kind } });
    toast(`${vehicle.owner} was asked for the ${name} paper.`);
  });
  if (paper?.state === 'sent') {
    return (
      <Link className="more" to={`/vehicles/papers?paper=${vehicle.vehicle_id}${kind}`}>
        Check this paper
      </Link>
    );
  }
  return (
    <>
      {paper?.file && (
        <a className="more" href={file(paper.file)} target="_blank" rel="noreferrer">
          Open the paper
        </a>
      )}
      {needsCare(paper) && (
        <button className="link more" disabled={busy} onClick={ask}>
          Ask for {paper ? 'a new' : 'this'} paper
        </button>
      )}
      {error && <span className="err more">{error.message}</span>}
    </>
  );
}
