/* All challans. Search, filter and pages are done by the server, over every challan and not only the visible ones. */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Dialog,
  Empty,
  Page,
  Plate,
  STATUS,
  SearchBox,
  Segments,
  Show,
  StatusChip,
  dayName,
  money,
  prettyPlate,
  useApi,
  useSettled,
} from '@sentra/shared';

const FILTERS = ['unpaid', 'overdue', 'paid', 'disputed', 'cancelled'];

export default function Challans() {
  // The search is kept in the address, so "back" and reload bring the same list again
  const [params, setParams] = useSearchParams();
  const [words, setWords] = useState(params.get('search') || '');
  const search = useSettled(words.trim());
  const status = params.get('status') || 'all';
  const page = Number(params.get('page')) || 1;
  const [rates, setRates] = useState(false);

  const change = (next) => {
    const wanted = { search, status, page: 1, ...next };
    const kept = Object.entries(wanted).filter(([, value]) => value && value !== 'all' && value !== 1);
    setParams(Object.fromEntries(kept), { replace: true });
  };
  useEffect(() => {
    if (search !== (params.get('search') || '')) change({ search });
  }); // compares on every render, which is cheap, and changes the address only once

  const list = useApi(`penalty/data/?${new URLSearchParams({ search, status, page })}`);
  const counts = list.data?.counts || {};
  const clear = () => {
    setWords('');
    setParams({}, { replace: true });
  };

  return (
    <Page
      title="Challans"
      action={
        <button className="btn quiet" onClick={() => setRates(true)}>
          Fine rates
        </button>
      }
    >
      <div className="stack tight">
        <SearchBox
          label="Search challans"
          placeholder="Search by plate, owner or challan number"
          value={words}
          onChange={(event) => setWords(event.target.value)}
        />
        <Segments
          label="Status"
          value={status}
          onChange={(next) => change({ status: next })}
          options={[['all', 'All', counts.all || 0], ...FILTERS.map((key) => [key, STATUS[key][0], counts[key] || 0])]}
        />
      </div>
      <div aria-live="polite" aria-busy={list.loading}>
        <Show of={list}>
          {({ challans, pages }) =>
            challans.length ? (
              <>
                <Rows challans={challans} />
                {pages > 1 && <Pages page={page} pages={pages} onChange={(next) => change({ page: next })} />}
              </>
            ) : (
              <Empty
                icon="search"
                title={search || status !== 'all' ? 'No challans match' : 'No challans yet'}
                action={
                  (search || status !== 'all') && (
                    <button className="btn quiet" onClick={clear}>
                      Clear search and filters
                    </button>
                  )
                }
              >
                {search
                  ? `Nothing found for “${search}”${status === 'all' ? '' : ' with this status'}.`
                  : status === 'all'
                    ? 'A challan appears here after an officer has approved a case in Review.'
                    : 'There is no challan with this status.'}
              </Empty>
            )
          }
        </Show>
      </div>
      {rates && <Rates onClose={() => setRates(false)} />}
    </Page>
  );
}

function Rows({ challans }) {
  const navigate = useNavigate();
  return (
    <table className="cards">
      <thead>
        <tr>
          <th>Number plate</th>
          <th>Status</th>
          <th>Offence</th>
          <th className="num">Fine</th>
          <th>Owner</th>
          <th>Seen</th>
        </tr>
      </thead>
      <tbody>
        {challans.map((c) => (
          <tr key={c.id} className="go" onClick={(event) => event.target.closest('a') || navigate(`/challans/${c.id}`)}>
            <td>
              <Link to={`/challans/${c.id}`} aria-label={`Challan ${c.id}, ${prettyPlate(c.plate)}`}>
                <Plate value={c.plate} />
              </Link>
            </td>
            <td>
              <StatusChip status={c.status} />
            </td>
            <td>{c.title}</td>
            <td className="num">
              <b>{money(c.amounts.total)}</b>
            </td>
            <td>{c.owner?.name || 'Not registered'}</td>
            <td className="sub">{dayName(c.seen_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Pages = ({ page, pages, onChange }) => (
  <nav className="row pages" aria-label="Pages">
    <button className="btn quiet" disabled={page <= 1} onClick={() => onChange(page - 1)}>
      Newer
    </button>
    <span>
      Page {page} of {pages}
    </span>
    <button className="btn quiet" disabled={page >= pages} onClick={() => onChange(page + 1)}>
      Older
    </button>
  </nav>
);

function Rates({ onClose }) {
  const rates = useApi('rates/');
  return (
    <Dialog title="Fine rates" onClose={onClose}>
      <p className="sub">
        Every screen and every challan uses this one table. These are sample amounts: check the state’s current
        notification before real use.
      </p>
      <Show of={rates}>
        {({ rates: rows, days_to_late_fee: days }) => (
          <dl className="kv">
            {rows.map((rate) => (
              <div key={rate.offence}>
                <dt>{rate.label}</dt>
                <dd>{money(rate.amount)}</dd>
              </div>
            ))}
            <div>
              <dt>Not paid after {days} days</dt>
              <dd>half the fine is added</dd>
            </div>
          </dl>
        )}
      </Show>
      <button className="btn" onClick={onClose}>
        Close
      </button>
    </Dialog>
  );
}
