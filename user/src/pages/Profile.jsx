import { useState } from 'react';
import { Dialog, Icon, Page, Pick, Show, call, signOut, useAction, useApi, useSession, useToast } from '@sentra/shared';
import { FaceSetup } from '../Face.jsx';

export default function Profile() {
  const { user_id: me } = useSession();
  const profile = useApi(`userdashboard/profile/${me}/`);
  return (
    <Page name="Profile">
      <Show of={profile}>
        {(person) => (
          <>
            <h1>{person.name}</h1>
            <dl className="kv">
              <div>
                <dt>Mobile</dt>
                <dd>{person.mobile_number.replace(/^(\d{5})/, '$1 ')}</dd>
              </div>
              <div>
                <dt>Driving licence</dt>
                <dd>{person.dl_number}</dd>
              </div>
              <div>
                <dt>Vehicles</dt>
                <dd>{person.vehicles}</dd>
              </div>
            </dl>
            <FaceSwitch on={person.face_check} onChange={(face_check) => profile.setData({ ...person, face_check })} />
          </>
        )}
      </Show>
      <button className="btn quiet full" onClick={signOut}>
        <Icon name="out" />
        Log out
      </button>
    </Page>
  );
}

function FaceSwitch({ on, onChange }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [remove, { busy, error }] = useAction(async () => {
    await call('userlogin/update-face/', { method: 'DELETE' });
    onChange(false);
    toast('The face check is off and the numbers are deleted.');
  });
  return (
    <section className="stack tight">
      <h2>Signing in</h2>
      <Pick type="checkbox" checked={on} disabled={busy} onChange={() => (on ? remove() : setAsking(true))}>
        <span className="grow">
          <b>Face check after the code</b>
          <br />
          <span className="sub small">Your photo is not kept, only 128 numbers.</span>
        </span>
      </Pick>
      {error && (
        <p className="err" role="alert">
          {error.message}
        </p>
      )}
      {asking && (
        <Dialog title="Switch on the face check" onClose={() => setAsking(false)}>
          <FaceSetup onSaved={() => onChange(true)} onClose={() => setAsking(false)} />
        </Dialog>
      )}
    </section>
  );
}
