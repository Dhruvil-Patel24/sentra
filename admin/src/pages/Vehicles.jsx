/* Vehicles that their owners have added. If a plate is not registered here, the page says so. */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Empty,
  Icon,
  PAPERS,
  Page,
  PaperState,
  Plate,
  SearchBox,
  Show,
  cleanPlate,
  count,
  isPlate,
  prettyPlate,
  useApi,
  useSettled,
} from '@sentra/shared';
import { useStats } from '../Layout.jsx';

export default function Vehicles() {
  const [params, setParams] = useSearchParams();
  const [words, setWords] = useState(params.get('q') || '');
  const search = useSettled(words.trim());
  const found = useApi(`documents/search/?${new URLSearchParams({ q: search })}`);
  const waiting = useStats().data?.waiting.papers;

  useEffect(() => {
    if (search !== (params.get('q') || '')) setParams(search ? { q: search } : {}, { replace: true });
  });

  return (
    <Page
      title="Vehicles"
      action={
        <Link className="link" to="/vehicles/papers">
          <Icon name="file" />
          {waiting ? `${count(waiting, 'paper')} to check` : 'Papers to check'}
        </Link>
      }
    >
      <SearchBox
        label="Search vehicles"
        placeholder="Search by number plate or owner"
        value={words}
        onChange={(event) => setWords(event.target.value)}
      />
      <div aria-live="polite" aria-busy={found.loading}>
        <Show of={found}>
          {({ vehicles, total }) =>
            vehicles.length ? (
              <>
                <Rows vehicles={vehicles} />
                {total > vehicles.length && (
                  <p className="sub">
                    The first {vehicles.length} of {total} vehicles. Search to find the others.
                  </p>
                )}
              </>
            ) : (
              <Empty
                icon="vehicles"
                title={
                  isPlate(search)
                    ? `No record for ${prettyPlate(search)}`
                    : search
                      ? 'No vehicle matches'
                      : 'No vehicles yet'
                }
              >
                Sentra only knows vehicles that their owners have added.
                {search && ' Check the plate, or look it up in the official register.'}
              </Empty>
            )
          }
        </Show>
      </div>
    </Page>
  );
}

function Rows({ vehicles }) {
  const navigate = useNavigate();
  return (
    <table className="cards">
      <thead>
        <tr>
          <th>Number plate</th>
          <th>Vehicle</th>
          <th>Owner</th>
          {PAPERS.map(([kind, name]) => (
            <th key={kind}>{name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {vehicles.map((v) => (
          <tr
            key={v.vehicle_id}
            className="go"
            onClick={(event) => event.target.closest('a') || navigate(`/vehicles/${cleanPlate(v.plate)}`)}
          >
            <td>
              <Link to={`/vehicles/${cleanPlate(v.plate)}`}>
                <Plate value={v.plate} />
              </Link>
            </td>
            <td>{v.vehicle_type}</td>
            <td>
              {v.owner}
              {!v.confirmed && <span className="sub"> (not confirmed)</span>}
            </td>
            {PAPERS.map(([kind, name]) => (
              <td key={kind} data-label={name}>
                <PaperState paper={v.papers[kind]} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
