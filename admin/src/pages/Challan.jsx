/* One challan with its picture, what it costs and what has happened to it. */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Amounts,
  Dialog,
  Evidence,
  History,
  Page,
  Plate,
  Show,
  StatusChip,
  call,
  day,
  isOpen,
  useAction,
  useApi,
  useToast,
  when,
} from '@sentra/shared';

export default function Challan() {
  const { id } = useParams();
  return <Details key={id} id={id} />;
}

function Details({ id }) {
  const challan = useApi(`penalty/details/${encodeURIComponent(id)}/`);
  return (
    <Page name={`Challan ${id}`} back={{ to: '/challans', children: 'All challans' }}>
      <Show of={challan}>
        {(c) => (
          <>
            <div className="row">
              <h1>Challan {c.id}</h1>
              <StatusChip status={c.status} />
            </div>
            <div className="case">
              <Evidence photo={c.photo} plate={c.plate} />
              <div className="stack wide">
                <div className="stack tight">
                  <Link to={`/vehicles/${c.plate}`} className="mark-logo" aria-label="Open this vehicle">
                    <Plate value={c.plate} big />
                  </Link>
                  <p>
                    {c.owner ? `${c.owner.name}, ${c.owner.vehicle_type.toLowerCase()}` : 'Not registered in Sentra'}
                  </p>
                </div>
                <dl className="kv">
                  <div>
                    <dt>Seen</dt>
                    <dd>{when(c.seen_at)}</dd>
                  </div>
                  <div>
                    <dt>Place</dt>
                    <dd>{c.place}</dd>
                  </div>
                  {c.due_at && isOpen(c) && (
                    <div>
                      <dt>Pay by</dt>
                      <dd>{day(c.due_at)}</dd>
                    </div>
                  )}
                  <Amounts challan={c} />
                </dl>
                <section className="stack tight">
                  <h2>What happened</h2>
                  <History log={c.log} />
                </section>
                <Actions challan={c} onChange={challan.setData} />
              </div>
            </div>
          </>
        )}
      </Show>
    </Page>
  );
}

function Actions({ challan, onChange }) {
  const { id, open_dispute: dispute } = challan;
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [remind, reminding] = useAction(async () => {
    onChange(await call(`penalty/remind/${id}/`, { method: 'POST' }));
    toast('Reminder sent.');
  });
  const [cancel, cancelling] = useAction(async () => {
    onChange(await call(`penalty/cancel/${id}/`, { method: 'POST' }));
    setAsking(false);
    toast(`Challan ${id} is cancelled.`);
  });
  if (dispute) {
    return (
      <Link className="btn full" to={`/disputes/${dispute}`}>
        Answer the dispute
      </Link>
    );
  }
  if (!isOpen(challan)) return null;
  return (
    <div className="stack tight">
      <button className="btn quiet full" disabled={reminding.busy} onClick={remind}>
        Send a reminder
      </button>
      {reminding.error && (
        <p className="err" role="alert">
          {reminding.error.message}
        </p>
      )}
      <button className="btn quiet full" onClick={() => setAsking(true)}>
        Cancel this challan
      </button>
      {asking && (
        <Dialog title={`Cancel challan ${id}?`} onClose={() => setAsking(false)}>
          <p>The owner is told that nothing is due. The picture and the history stay on record.</p>
          {cancelling.error && <p className="err">{cancelling.error.message}</p>}
          <div className="row">
            <button className="btn" disabled={cancelling.busy} onClick={cancel}>
              Cancel challan
            </button>
            <button className="btn quiet" onClick={() => setAsking(false)}>
              Keep it
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
