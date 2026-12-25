/* The first page: what is due, what needs care, and every challan. */
import { Link } from 'react-router-dom';
import {
  Chip,
  Empty,
  Failed,
  Icon,
  Note,
  PAPERS,
  Page,
  Show,
  StatusChip,
  Thumb,
  call,
  count,
  day,
  dayName,
  daysUntil,
  isOpen,
  money,
  needsCare,
  prettyPlate,
  useAction,
  useApi,
  useSession,
  when,
} from '@sentra/shared';

export default function Challans() {
  const { user_id: me } = useSession();
  const challans = useApi(`userviolations/history/${me}/`, { every: 30000 });
  const cars = useApi(`uservehicles/list/${me}/`);
  const vehicles = cars.data?.vehicles;
  return (
    <Page name="Your challans">
      <h1 className="vh">Your challans</h1>
      <Show of={challans}>
        {({ challans: all }) => (
          <>
            {cars.error && <Failed error={cars.error} onRetry={cars.reload} />}
            {vehicles?.length === 0 ? <NoVehicle /> : <Due challans={all} vehicles={vehicles} />}
            <Messages me={me} />
            {vehicles && <Care vehicles={vehicles} />}
            <Group title="Open" challans={all.filter(isOpen)} />
            <Group title="Being checked" challans={all.filter((c) => c.status === 'disputed')} />
            <Group title="Settled" challans={all.filter((c) => ['paid', 'cancelled'].includes(c.status))} />
          </>
        )}
      </Show>
    </Page>
  );
}

const NoVehicle = () => (
  <Empty
    icon="vehicles"
    title="Add your vehicle first"
    action={
      <Link className="btn" to="/vehicles">
        Add a vehicle
      </Link>
    }
  >
    When an officer has checked its RC, you see its challans here.
  </Empty>
);

/** The first line answers the first question: do I owe anything, how much, and by when. */
function Due({ challans, vehicles }) {
  const open = challans.filter(isOpen);
  if (open.length) {
    const late = open.filter((c) => c.status === 'overdue').length;
    const first = open.map((c) => c.due_at).sort()[0];
    return (
      <div className="stack tight">
        <p className="strong">To pay</p>
        <p className="due">{money(open.reduce((sum, c) => sum + c.amounts.total, 0))}</p>
        <p className="sub">
          {count(open.length, 'challan')},{' '}
          {!late ? `pay by ${day(first)}` : late === open.length ? 'overdue' : `${late} overdue`}
        </p>
      </div>
    );
  }
  // Not a word about "nothing to pay" while no vehicle is confirmed, because nobody knows yet
  if (!challans.length && !vehicles?.some((v) => v.confirmed)) return null;
  const held = challans.filter((c) => c.status === 'disputed').length;
  return (
    <div className="stack tight">
      <p className="due words">Nothing to pay</p>
      <p className="sub">{held ? `${count(held, 'challan')} being checked` : 'You’re all settled. Ride safe.'}</p>
    </div>
  );
}

/** Messages from the officers. Opening the challan or closing the message marks it as read. */
function Messages({ me }) {
  const address = `userdashboard/messages/${me}/`;
  const { data, setData } = useApi(address, { every: 60000 });
  const [read] = useAction(async (id) => setData(await call(address, { json: { id } })));
  if (!data?.messages.length) return null;
  return (
    <section className="note news" aria-label="New messages">
      {data.messages.map((message) => {
        const { violation_id: challan, vehicle_id: vehicle } = message.about;
        return (
          <div key={message.id}>
            <p>{message.text}</p>
            <p className="sub small">
              {when(message.at)}
              {(challan || vehicle) && (
                <Link to={challan ? `/challans/${challan}` : '/vehicles'} onClick={() => read(message.id)}>
                  {challan ? 'Open the challan' : 'Open your vehicles'}
                </Link>
              )}
            </p>
            <button className="close" onClick={() => read(message.id)} aria-label="Mark as read">
              <Icon name="x" />
            </button>
          </div>
        );
      })}
    </section>
  );
}

/** Vehicles that are not confirmed yet, and the paper that ends first. */
function Care({ vehicles }) {
  const papers = vehicles
    .filter((vehicle) => vehicle.confirmed)
    .flatMap(({ plate, papers: all }) =>
      PAPERS.filter(([kind]) => all[kind] && needsCare(all[kind])).map(([kind, name]) => ({
        plate,
        name,
        left: all[kind].state === 'refused' ? -Infinity : daysUntil(all[kind].expires_at),
      })),
    )
    .sort((a, b) => a.left - b.left);
  const [first] = papers;
  return (
    <>
      {vehicles
        .filter((vehicle) => !vehicle.confirmed)
        .map(({ vehicle_id: id, plate, papers: { rc } }) =>
          rc?.state === 'sent' ? (
            <Note key={id} icon="clock" title={`${prettyPlate(plate)} is being checked`}>
              <p>An officer is looking at its RC. After that you see its challans here.</p>
            </Note>
          ) : (
            <Note key={id} tone="amber" icon="alert" title={`${prettyPlate(plate)} is not confirmed yet`}>
              <p>Upload its RC. When an officer has checked it, you see its challans here.</p>
              <Link className="link" to="/vehicles">
                Upload the RC
              </Link>
            </Note>
          ),
        )}
      {first && (
        <Note
          tone={first.left < 0 ? 'red' : 'amber'}
          icon={first.left < 0 ? 'alert' : 'clock'}
          title={`${first.name} ${words(first.left)}`}
        >
          <p>
            {prettyPlate(first.plate)}
            {papers.length > 1 &&
              `, and ${papers.length - 1} more ${papers.length === 2 ? 'paper needs' : 'papers need'} care`}
          </p>
          <Link className="link" to="/vehicles">
            Upload a new paper
          </Link>
        </Note>
      )}
    </>
  );
}

function words(left) {
  if (left === -Infinity) return 'was not accepted';
  if (left < 0) return 'has expired';
  return left ? `ends in ${count(left, 'day')}` : 'ends today';
}

const Group = ({ title, challans }) =>
  challans.length > 0 && (
    <section className="list">
      <h2>{title}</h2>
      {challans.map((c) => (
        <Link key={c.id} className="ch" to={`/challans/${c.id}`}>
          <Thumb photo={c.photo} size={68} />
          <span>
            <b>{c.title}</b>
            <br />
            <span className="sub small">
              {prettyPlate(c.plate)}
              <br />
              {dayName(c.seen_at)}
            </span>
          </span>
          <span className="amt">
            {c.status !== 'cancelled' && money(c.amounts.total)}
            {c.is_new && c.status === 'unpaid' ? <Chip tone="blue">New</Chip> : <StatusChip status={c.status} />}
          </span>
        </Link>
      ))}
    </section>
  );
