/* My vehicles and their papers. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Chip,
  Dialog,
  Empty,
  Field,
  Icon,
  PAPERS,
  Page,
  PaperState,
  Plate,
  Show,
  call,
  count,
  file as address,
  formOf,
  isPlate,
  missing,
  money,
  needsCare,
  prettyPlate,
  useAction,
  useApi,
  useSession,
  useToast,
} from '@sentra/shared';
import { FileField } from '../FileField.jsx';

const TYPES = ['Scooter', 'Motorcycle', 'Car'];

export default function Vehicles() {
  const { user_id: me } = useSession();
  const vehicles = useApi(`uservehicles/list/${me}/`);
  const [adding, setAdding] = useState(false);
  const [paper, setPaper] = useState(null); // the one that is being uploaded: {vehicle, kind, name}
  const add = (
    <button className="btn quiet full" onClick={() => setAdding(true)}>
      <Icon name="plus" />
      Add a vehicle
    </button>
  );
  return (
    <Page title="Your vehicles">
      <Show of={vehicles}>
        {({ vehicles: list }) =>
          list.length ? (
            <>
              {list.map((vehicle) => (
                <Vehicle key={vehicle.vehicle_id} vehicle={vehicle} onUpload={setPaper} />
              ))}
              {add}
            </>
          ) : (
            <Empty icon="vehicles" title="No vehicle yet" action={add}>
              Add your vehicle and upload its RC. When an officer has checked it, you see its challans.
            </Empty>
          )
        }
      </Show>
      {adding && <AddVehicle me={me} onAdded={vehicles.reload} onClose={() => setAdding(false)} />}
      {paper && <Upload me={me} {...paper} onSent={vehicles.reload} onClose={() => setPaper(null)} />}
    </Page>
  );
}

function Vehicle({ vehicle, onUpload }) {
  const { plate, vehicle_type: type, confirmed, papers, overdue } = vehicle;
  return (
    <section className="box stack tight" aria-label={prettyPlate(plate)}>
      <div className="row between">
        <Plate value={plate} />
        <span className="sub">{type}</span>
      </div>
      {!confirmed && (
        <div className="stack tight">
          <Chip tone="amber" icon="clock">
            Not confirmed yet
          </Chip>
          <p className="sub small">
            {papers.rc?.state === 'sent'
              ? 'An officer is looking at the RC. After that you see the challans of this vehicle.'
              : 'Upload the RC first. When an officer has checked it, you see the challans of this vehicle.'}
          </p>
        </div>
      )}
      <dl className="kv">
        {PAPERS.map(([kind, name]) => (
          <div key={kind}>
            <dt>{name}</dt>
            <dd>
              <PaperState paper={papers[kind]} sent="Being checked" />
              {papers[kind]?.state === 'refused' && <span className="why">{papers[kind].reason}</span>}
              <span className="care">
                {kind === 'puc' && overdue ? (
                  <span className="why">
                    {count(overdue.count, 'challan is', 'challans are')} overdue.{' '}
                    <Link to="/">Pay {money(overdue.total)}</Link> first, then you can upload a new PUC.
                  </span>
                ) : needsCare(papers[kind]) ? (
                  <button className="link" onClick={() => onUpload({ vehicle, kind, name })}>
                    Upload the {papers[kind] ? 'new ' : ''}paper <span className="vh">for {name}</span>
                  </button>
                ) : (
                  papers[kind].file && (
                    <a className="link" href={address(papers[kind].file)} target="_blank" rel="noreferrer">
                      Open <span className="vh">the {name} paper</span>
                    </a>
                  )
                )}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function AddVehicle({ me, onAdded, onClose }) {
  const toast = useToast();
  const [plate, setPlate] = useState('');
  const [type, setType] = useState(TYPES[0]);
  const [add, { busy, error, clear }] = useAction(async () => {
    if (!isPlate(plate)) {
      throw missing('Write it as on the plate, for example GJ 01 AB 1234 or 22 BH 1234 AA.', 'plate');
    }
    await call(`uservehicles/add/${me}/`, { json: { plate, vehicle_type: type } });
    await onAdded();
    onClose();
    toast(`${prettyPlate(plate)} is added. Now upload its RC.`);
  });
  return (
    <Dialog title="Add a vehicle" onClose={onClose}>
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Field
          label="Number plate"
          className="plateinput"
          placeholder="GJ 01 AB 1234"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck="false"
          maxLength={16}
          autoFocus
          value={plate}
          onChange={(event) => {
            setPlate(event.target.value);
            clear();
          }}
          error={error?.message}
        />
        <Field as="select" label="Type" value={type} onChange={(event) => setType(event.target.value)}>
          {TYPES.map((one) => (
            <option key={one}>{one}</option>
          ))}
        </Field>
        <div className="row">
          <button className="btn" disabled={busy}>
            Add vehicle
          </button>
          <button type="button" className="btn quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Upload({ me, vehicle, kind, name, onSent, onClose }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [ends, setEnds] = useState('');
  const [send, { busy, error }] = useAction(async () => {
    if (!file) throw missing('Choose a file first.', 'file');
    if (!ends) throw missing('Enter the date until which the paper is valid.', 'expires_at');
    const form = formOf({ vehicle_id: vehicle.vehicle_id, kind, expires_at: ends, file });
    await call(`uservehicles/upload-document/${me}/`, { form });
    await onSent();
    onClose();
    toast(`${name} paper sent. An officer will check it.`);
  });
  const wrong = (field) => error?.field === field && error.message;
  return (
    <Dialog title={`${name} paper for ${prettyPlate(vehicle.plate)}`} onClose={onClose}>
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <FileField label="Photo or PDF of the paper" file={file} onChange={setFile} error={wrong('file')} />
        <Field
          label="Valid until"
          type="date"
          min={new Date().toLocaleDateString('en-CA')} // 2026-12-25
          value={ends}
          onChange={(event) => setEnds(event.target.value)}
          error={wrong('expires_at')}
        />
        {error && !error.field && (
          <p className="err" role="alert">
            {error.message}
          </p>
        )}
        <div className="row">
          <button className="btn" disabled={busy}>
            {busy ? 'Sending…' : 'Send paper'}
          </button>
          <button type="button" className="btn quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
