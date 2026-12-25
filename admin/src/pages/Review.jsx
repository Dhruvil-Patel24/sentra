/*
 * Cases that wait for an officer. Nothing reaches a citizen before a person has looked at the picture here.
 * A approves and R rejects, so a full list can be worked through without the mouse. Both can be undone for a minute.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Empty,
  Evidence,
  Failed,
  Field,
  Page,
  Pick,
  Show,
  Thumb,
  call,
  cleanPlate,
  clock,
  dayName,
  isPlate,
  money,
  percent,
  prettyPlate,
  useAction,
  useApi,
  usePause,
  useSettled,
  useToast,
  when,
} from '@sentra/shared';
import { useStats } from '../Layout.jsx';

const PLATE_NOT_READ = 2; // place of "The plate can't be read" in the server's list of reasons

export default function Review() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const stats = useStats();
  const cases = useApi('livedetection/violations/', { every: 10000 });
  const rates = useApi('rates/');
  const pause = usePause();

  async function undo(number) {
    try {
      await call('livedetection/process-violation/', { json: { id: number, action: 'undo' } });
    } catch (problem) {
      toast(problem.message);
      return;
    }
    await cases.reload();
    stats.reload();
    navigate(`/review/${number}`);
  }

  function done(number, words, link) {
    pause.decided();
    cases.setData({ ...cases.data, cases: cases.data.cases.filter((c) => c.id !== number) });
    cases.reload();
    stats.reload();
    navigate('/review');
    toast(words, { link, undo: () => undo(number) });
  }

  return (
    <Page title="Review">
      <Show of={cases}>
        {({ cases: list, total, reasons }) => {
          const chosen = list.find((c) => c.id === id) || list[0];
          if (!chosen) {
            return (
              <Empty
                icon="check"
                title="Nothing to review"
                action={
                  <Link className="btn quiet" to="/live">
                    Go to the live camera
                  </Link>
                }
              >
                New cases appear here when a camera is sure about a rider without a helmet.
              </Empty>
            );
          }
          return (
            <>
              {id && chosen.id !== id && <p className="sub">Case {id} is already decided. This is the next one.</p>}
              {rates.error && <Failed error={rates.error} onRetry={rates.reload} />}
              <div className="duo">
                <nav className="queue" aria-label="Cases waiting">
                  {list.map((c) => (
                    <Link key={c.id} to={`/review/${c.id}`} aria-current={c === chosen || undefined}>
                      <Thumb photo={c.photo} />
                      <b>{c.plate ? prettyPlate(c.plate) : 'Plate not read'}</b>
                      <span>
                        {dayName(c.seen_at) === 'Today' ? clock(c.seen_at) : when(c.seen_at)},{' '}
                        {c.offences.includes('triple_riding') ? 'three riders' : 'no helmet'}
                      </span>
                    </Link>
                  ))}
                  {total > list.length && <p className="sub small">and {total - list.length} more</p>}
                </nav>
                <Case
                  key={chosen.id}
                  item={chosen}
                  reasons={reasons}
                  rates={rates.data?.rates}
                  pause={pause}
                  onDone={done}
                />
              </div>
            </>
          );
        }}
      </Show>
    </Page>
  );
}

function Case({ item, reasons, rates, pause, onDone }) {
  const [plate, setPlate] = useState(prettyPlate(item.plate));
  const [offences, setOffences] = useState(item.offences);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState(reasons[item.plate ? 0 : PLATE_NOT_READ]);
  const send = (json) => call('livedetection/process-violation/', { json: { id: item.id, ...json } });

  const [approve, approving] = useAction(async () => {
    if (pause.tooSoon()) return;
    const { owner } = await send({ action: 'approve', plate, offences });
    onDone(item.id, `Challan ${item.id} issued${owner ? ` to ${owner}` : ''}.`, [`/challans/${item.id}`, 'View']);
  });
  const [reject, rejected] = useAction(async () => {
    await send({ action: 'reject', reason });
    onDone(item.id, `Case rejected: ${reason[0].toLowerCase()}${reason.slice(1)}.`);
  });

  const keys = useRef(null);
  useEffect(() => {
    keys.current = { a: () => !rejecting && rates && approve(), r: () => setRejecting(true) };
  });
  useEffect(() => {
    const press = (event) => {
      const typing = event.target.closest?.('input:not([type=checkbox], [type=radio]), textarea, select, dialog');
      if (typing || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      keys.current[event.key.toLowerCase()]?.();
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);

  const change = (offence, on) => setOffences((old) => (on ? [...old, offence] : old.filter((o) => o !== offence)));
  const choices = (rates || []).filter((rate) => ['no_helmet', 'triple_riding'].includes(rate.offence));
  const fine = choices.reduce((sum, rate) => sum + (offences.includes(rate.offence) ? rate.amount : 0), 0);
  const { error } = approving;

  return (
    <div className="case">
      <Evidence photo={item.photo} plate={item.plate} />
      <div className="stack">
        {rejecting ? (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              reject();
            }}
          >
            <fieldset className="stack tight">
              <legend>Why is this case wrong?</legend>
              {reasons.map((words) => (
                <Pick
                  key={words}
                  name="reason"
                  checked={words === reason}
                  onChange={() => setReason(words)}
                  autoFocus={words === reason}
                >
                  {words}
                </Pick>
              ))}
            </fieldset>
            {rejected.error && <p className="err">{rejected.error.message}</p>}
            <button className="btn full" disabled={rejected.busy}>
              Reject case
            </button>
            <button type="button" className="btn quiet full" onClick={() => setRejecting(false)}>
              Back
            </button>
          </form>
        ) : (
          <form
            className="stack"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              approve();
            }}
          >
            <PlateField
              value={plate}
              onChange={(words) => {
                setPlate(words);
                approving.clear();
              }}
              item={item}
              error={error?.field === 'plate' && error.message}
            />
            <fieldset className="stack tight">
              <legend>Offence</legend>
              {choices.map((rate) => (
                <Pick
                  key={rate.offence}
                  type="checkbox"
                  checked={offences.includes(rate.offence)}
                  onChange={(event) => change(rate.offence, event.target.checked)}
                >
                  <span className="grow">{rate.label}</span>
                  <b>{money(rate.amount)}</b>
                </Pick>
              ))}
            </fieldset>
            <dl className="kv">
              <Row name="Model’s confidence">{item.confidence === null ? 'Not known' : percent(item.confidence)}</Row>
              <Row name="Frames that agree">{item.agree ? `${item.agree} of ${item.frames || 10}` : 'One photo'}</Row>
              <Row name="Seen">{when(item.seen_at)}</Row>
              <Row name="Place">{item.place}</Row>
              <div className="total">
                <dt>Fine</dt>
                <dd>{money(fine)}</dd>
              </div>
            </dl>
            {error && error.field !== 'plate' && (
              <p className="err" role="alert">
                {error.message}
              </p>
            )}
            <button className="btn full" disabled={approving.busy || !rates}>
              {approving.busy ? 'Issuing…' : 'Issue challan'} <kbd>A</kbd>
            </button>
            <button type="button" className="btn quiet full" onClick={() => setRejecting(true)}>
              Reject <kbd>R</kbd>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

const Row = ({ name, children }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

/** The plate can be corrected, and right below it stands whose vehicle it is. */
function PlateField({ value, onChange, item, error }) {
  const typed = useSettled(cleanPlate(value));
  const known = typed === item.plate && item.owner;
  const car = useApi(isPlate(typed) && !known ? `documents/vehicle/${typed}/` : null);
  const owner = known || (car.data?.confirmed && { name: car.data.owner, vehicle_type: car.data.vehicle_type });
  let hint = '';
  if (owner) hint = `Registered to ${owner.name}, ${owner.vehicle_type.toLowerCase()}`;
  else if (car.data || car.error?.code === 'not_found')
    hint = 'Not registered in Sentra. The owner sees the challan after adding this vehicle.';
  else if (!item.plate && !typed) hint = 'The camera could not read it. Type it only if you can see it clearly.';
  return (
    <Field
      label="Number plate"
      className="plateinput"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck="false"
      hint={hint}
      error={error}
    />
  );
}
