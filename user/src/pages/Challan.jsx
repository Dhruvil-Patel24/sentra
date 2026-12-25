/* One challan: the photo first, then what it costs, then what can be done. */
import { Link } from 'react-router-dom';
import {
  Amounts,
  Frame,
  Icon,
  Page,
  Plate,
  Show,
  StatusChip,
  clock,
  day,
  isOpen,
  lower,
  money,
  prettyPlate,
  when,
} from '@sentra/shared';
import { useChallan } from '../useChallan.js';

export default function Challan() {
  const { id, challan } = useChallan();
  return (
    <Page name={`Challan ${id}`} className="wide" back={{ to: '/', children: 'Your challans' }}>
      <Show of={challan}>
        {(c) => (
          <>
            <div className="row">
              <h1>{c.title}</h1>
              <StatusChip status={c.status} />
            </div>
            <div className="ticket">
              <div className="slip">
                {c.photo && (
                  <Frame
                    near
                    photo={c.photo}
                    plate={c.plate}
                    alt="Photo of your vehicle with boxes on the heads and the number plate"
                  />
                )}
                <div className="stack tight">
                  <Plate value={c.plate} big />
                  <p>
                    {c.place}
                    <br />
                    <span className="sub">{when(c.seen_at)}</span>
                  </p>
                </div>
              </div>
              <div className="stack">
                <dl className="kv">
                  <div>
                    <dt>Challan</dt>
                    <dd>{c.id}</dd>
                  </div>
                  {isOpen(c) && (
                    <div>
                      <dt>Pay by</dt>
                      <dd>{day(c.due_at)}</dd>
                    </div>
                  )}
                  <Amounts challan={c} />
                </dl>
                {c.dispute && <Answer dispute={c.dispute} />}
                <Actions challan={c} />
              </div>
            </div>
          </>
        )}
      </Show>
    </Page>
  );
}

const Answer = ({ dispute: { reason, status, reply } }) => (
  <div className="note">
    <b>Your dispute: {reason}</b>
    {status === 'waiting' ? (
      <p>An officer is looking at it. You don’t have to pay while it is open.</p>
    ) : (
      <p className="quote">{reply}</p>
    )}
  </div>
);

function Actions({ challan }) {
  if (isOpen(challan)) {
    return (
      <div className="stack tight">
        <Link className="btn full" to={`/challans/${challan.id}/pay`} state={{ fromChallan: true }}>
          Pay {money(challan.amounts.total)}
        </Link>
        {!challan.dispute && (
          <Link className="btn quiet full" to={`/challans/${challan.id}/dispute`}>
            This is wrong
          </Link>
        )}
      </div>
    );
  }
  if (challan.status !== 'paid') return null;
  return (
    <div className="stack tight">
      <button className="btn quiet full" onClick={() => download(challan)}>
        <Icon name="download" />
        Download receipt
      </button>
      <p className="sub small">
        Paid {challan.paid_how && `by ${lowerFirst(challan.paid_how)} `}on {lower(when(challan.paid_at))}
      </p>
    </div>
  );
}

const lowerFirst = (words) => (words === 'UPI' ? words : words[0].toLowerCase() + words.slice(1));

function download(c) {
  const lines = [
    'SENTRA RECEIPT',
    'This was a demo payment. No money was moved.',
    '',
    `Challan:       ${c.id}`,
    `Number plate:  ${prettyPlate(c.plate)}`,
    `Offence:       ${c.title}`,
    `Place:         ${c.place}`,
    `Seen:          ${day(c.seen_at)}, ${clock(c.seen_at)}`,
    `Paid:          ${money(c.amounts.total)}${c.paid_how ? ` by ${lowerFirst(c.paid_how)}` : ''}`,
    `Paid on:       ${day(c.paid_at)}, ${clock(c.paid_at)}`,
    '',
  ];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/plain' }));
  link.download = `${c.id}-receipt.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
