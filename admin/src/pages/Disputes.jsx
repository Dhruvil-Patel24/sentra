/* What owners say is wrong, next to the picture it is about. No decision without a reply to the owner. */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Amounts,
  Chip,
  Empty,
  Evidence,
  Field,
  Icon,
  Page,
  Plate,
  Show,
  call,
  dayName,
  file,
  lower,
  missing,
  prettyPlate,
  useAction,
  useApi,
  useToast,
  when,
} from '@sentra/shared';
import { useStats } from '../Layout.jsx';

export default function Disputes() {
  const { id } = useParams();
  const disputes = useApi('userdisputes/history/', { every: 20000 });
  return (
    <Page title="Disputes">
      <Show of={disputes}>
        {({ disputes: all }) => {
          if (!all.length) {
            return (
              <Empty icon="disputes" title="No disputes yet">
                When an owner says that a challan is wrong, it appears here together with the picture.
              </Empty>
            );
          }
          const open = all.filter((d) => d.status === 'waiting');
          const answered = all.filter((d) => d.status !== 'waiting');
          const chosen = all.find((d) => d.id === id) || all[0];
          return (
            <div className="duo">
              <div className="stack">
                <List title="Waiting" rows={open} chosen={chosen}>
                  All answered.
                </List>
                {answered.length > 0 && <List title="Answered" rows={answered} chosen={chosen} />}
              </div>
              <Dispute key={chosen.id} dispute={chosen} onDecided={disputes.reload} />
            </div>
          );
        }}
      </Show>
    </Page>
  );
}

const List = ({ title, rows, chosen, children }) => (
  <nav className="stack tight" aria-label={title}>
    <h2 className="h3">{title}</h2>
    {rows.length ? (
      <div className="queue">
        {rows.map((d) => (
          <Link key={d.id} className="plain" to={`/disputes/${d.id}`} aria-current={d === chosen || undefined}>
            <b>{d.reason}</b>
            <span>
              {prettyPlate(d.challan.plate)}, {lower(dayName(d.at))}
            </span>
          </Link>
        ))}
      </div>
    ) : (
      <p className="sub">{children}</p>
    )}
  </nav>
);

function Dispute({ dispute: d, onDecided }) {
  const { challan } = d;
  return (
    <div className="case">
      <div className="stack">
        <div className="stack tight">
          <div className="row">
            <h2>{d.reason}</h2>
            {d.status === 'accepted' && (
              <Chip tone="green" icon="check">
                Accepted
              </Chip>
            )}
            {d.status === 'kept' && <Chip icon="x">Not accepted</Chip>}
          </div>
          <blockquote>“{d.text}”</blockquote>
          <p className="sub">
            {d.by || 'The owner'}, {lower(when(d.at))}
          </p>
          {d.file && (
            <a className="link" href={file(d.file)} target="_blank" rel="noreferrer">
              <Icon name="file" />
              Open what the owner attached
            </a>
          )}
        </div>
        <Evidence photo={challan.photo} plate={challan.plate} />
      </div>
      <div className="stack wide">
        <div className="stack tight">
          <Plate value={challan.plate} big />
          <dl className="kv">
            <div>
              <dt>Challan</dt>
              <dd>
                <Link to={`/challans/${challan.id}`}>{challan.id}</Link>
              </dd>
            </div>
            <div>
              <dt>Seen</dt>
              <dd>{when(challan.seen_at)}</dd>
            </div>
            <Amounts challan={challan} />
          </dl>
        </div>
        {d.status === 'waiting' ? (
          <Answer dispute={d} onDecided={onDecided} />
        ) : (
          <div className="note">
            <b>Reply{d.decided_at && `, ${lower(dayName(d.decided_at))}`}</b>
            <p>{d.reply}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Answer({ dispute, onDecided }) {
  const navigate = useNavigate();
  const toast = useToast();
  const stats = useStats();
  const [reply, setReply] = useState('');
  const [decide, { busy, error, clear }] = useAction(async (accept) => {
    if (reply.trim().length < 5) throw missing('Write a short reply. The owner sees it with your decision.');
    await call(`userdisputes/decide/${dispute.id}/`, { json: { accept, reply } });
    const number = dispute.challan.id;
    toast(
      accept
        ? `Dispute accepted. Challan ${number} is cancelled.`
        : `Challan ${number} stays. The owner has your reply.`,
    );
    stats.reload();
    navigate('/disputes');
    await onDecided();
  });
  return (
    <div className="stack">
      <Field
        as="textarea"
        label="Reply to the owner"
        placeholder="Say what you checked and what you decided"
        value={reply}
        maxLength={2000}
        onChange={(event) => {
          setReply(event.target.value);
          clear();
        }}
        error={error?.message}
      />
      <button className="btn full" disabled={busy} onClick={() => decide(true)}>
        Accept and cancel the challan
      </button>
      <button className="btn quiet full" disabled={busy} onClick={() => decide(false)}>
        Keep the challan
      </button>
    </div>
  );
}
