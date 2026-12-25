/* The first page: what is waiting for an officer, then today's numbers. */
import { Link } from 'react-router-dom';
import {
  Bars,
  Chip,
  Icon,
  Lines,
  Page,
  Show,
  TableView,
  day,
  lower,
  money,
  percent,
  useApi,
  when,
} from '@sentra/shared';
import { useStats } from '../Layout.jsx';

const hourName = (hour) => `${hour % 12 || 12} ${hour < 12 ? 'am' : 'pm'}`;

export default function Overview() {
  const stats = useStats();
  const trends = useApi('dashboard/violation-trends/');
  const cameras = useApi('livefeed/cameras/', { every: 15000 });
  return (
    <Page title="Overview">
      <Show of={stats}>
        {({ waiting, today, hours }) => (
          <>
            <section className="stack tight">
              <h2>Waiting for you</h2>
              <div className="todo">
                <Todo to="/review" number={waiting.cases} one="case to review" many="cases to review" />
                <Todo to="/disputes" number={waiting.disputes} one="dispute to answer" many="disputes to answer" />
                <Todo to="/vehicles/papers" number={waiting.papers} one="paper to check" many="papers to check" />
                <Todo to="/live" number={waiting.cameras_offline} one="camera is offline" many="cameras are offline" />
              </div>
            </section>
            <section className="stack tight">
              <h2>Today so far</h2>
              <dl className="nums">
                <div>
                  <dt>Riders checked</dt>
                  <dd>{today.riders.toLocaleString('en-IN')}</dd>
                </div>
                <div>
                  <dt>Without a helmet</dt>
                  <dd>
                    {today.bare.toLocaleString('en-IN')}{' '}
                    {today.riders > 0 && <small>{percent(today.bare / today.riders)}</small>}
                  </dd>
                </div>
                <div>
                  <dt>Challans issued</dt>
                  <dd>{today.issued}</dd>
                </div>
                <div>
                  <dt>Fines paid</dt>
                  <dd>{money(today.paid)}</dd>
                </div>
              </dl>
            </section>
            <div className="two">
              <section className="stack tight">
                <h2>Riders without a helmet, by hour</h2>
                {hours.length ? <ByHour hours={hours} /> : <NoRiders>No riders counted yet today.</NoRiders>}
              </section>
              <section className="stack tight">
                <h2>Riders wearing a helmet, last 14 days</h2>
                <Show of={trends}>
                  {({ days }) =>
                    days.some((d) => d.riders) ? (
                      <ByDay days={days} />
                    ) : (
                      <NoRiders>No riders counted in the last 14 days.</NoRiders>
                    )
                  }
                </Show>
              </section>
            </div>
          </>
        )}
      </Show>
      <section className="stack tight">
        <h2>Cameras</h2>
        <Show of={cameras}>{({ cameras: rows }) => <Cameras rows={rows} />}</Show>
      </section>
    </Page>
  );
}

const Todo = ({ to, number, one, many }) => (
  <Link to={to} className={number ? '' : 'none'}>
    <strong>{number}</strong> <span>{number === 1 ? one : many}</span>
    <Icon name="next" />
  </Link>
);

const NoRiders = ({ children }) => (
  <p className="nodata">
    {children} The chart fills up as soon as a camera with a trained model sees riders.{' '}
    <Link to="/live">Live camera</Link>
  </p>
);

function ByHour({ hours }) {
  return (
    <>
      <Bars
        label="Riders without a helmet for each hour today"
        rows={hours.map(({ hour, riders, bare }) => ({
          name: hourName(hour).replace(' ', ''),
          value: bare,
          words: `${hourName(hour)}: ${bare} of ${riders} riders without a helmet`,
          tip: (
            <>
              <b>{bare}</b> of {riders} riders, {hourName(hour)}
            </>
          ),
        }))}
      />
      <TableView
        head={['Hour', 'Riders checked', 'Without a helmet']}
        rows={hours.map((h) => [hourName(h.hour), h.riders, h.bare])}
      />
    </>
  );
}

function ByDay({ days }) {
  const worn = days.map((d) => (d.riders ? Math.round((1 - d.bare / d.riders) * 100) : null));
  const known = worn.filter((share) => share !== null);
  // The axis starts near the lowest day, in steps of ten, so that a change of a few percent can be seen
  const from = Math.max(0, Math.min(80, Math.floor((Math.min(...known) - 1) / 10) * 10));
  const step = (100 - from) / 10 <= 4 ? 10 : 20;
  const ticks = Array.from({ length: Math.ceil((100 - from) / step) + 1 }, (_, n) => 100 - n * step).reverse();
  const name = (n) => day(`${days[n].day}T12:00`);
  return (
    <>
      <Lines
        label={`Share of riders with a helmet over 14 days, now ${known[known.length - 1]} percent`}
        height={210}
        right={46}
        x={days.map((_, n) => n)}
        xTicks={[0, 4, 8, 12]}
        xWords={(n) => name(n).slice(0, -5)}
        y={ticks}
        yWords={(share) => `${share}%`}
        series={[{ name: 'With a helmet', color: 'var(--c1)', values: worn, end: `${known[known.length - 1]}%` }]}
        tip={(n) =>
          worn[n] === null ? (
            `Nobody counted on ${name(n)}`
          ) : (
            <>
              <b>{worn[n]}%</b> on {name(n)}
            </>
          )
        }
      />
      <TableView
        head={['Day', 'Riders checked', 'Wearing a helmet']}
        rows={days.map((d, n) => [name(n), d.riders, worn[n] === null ? 'No riders' : `${worn[n]}%`])}
      />
    </>
  );
}

function Cameras({ rows }) {
  if (!rows.length) {
    return (
      <p className="nodata">
        No road camera is added yet. <Link to="/live">Add one on the live camera page</Link>, or use the camera of this
        device there.
      </p>
    );
  }
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Camera</th>
            <th>State</th>
            <th>Last picture</th>
            <th className="num">Frames a second</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((camera) => (
            <tr key={camera.id}>
              <td>
                <Link to={`/live/${camera.id}`}>
                  <b>{camera.name}</b>
                </Link>
                {camera.place && `, ${camera.place}`}
              </td>
              <td>
                {camera.on ? (
                  <Chip tone="green" icon="check">
                    Live
                  </Chip>
                ) : (
                  <Chip tone="red" icon="alert">
                    Offline
                  </Chip>
                )}
              </td>
              <td>{camera.on ? 'Now' : camera.last_seen ? lower(when(camera.last_seen)) : 'None yet'}</td>
              <td className="num">{camera.speed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
