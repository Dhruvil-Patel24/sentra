import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Field, Page, Pick, Show, call, formOf, isOpen, missing, useAction, useToast } from '@sentra/shared';
import { FileField } from '../FileField.jsx';
import { useChallan } from '../useChallan.js';

const REASONS = ['I was wearing a helmet', 'The number plate is not mine', 'I sold this vehicle', 'Something else'];

export default function Dispute() {
  const { id, me, challan } = useChallan();
  return (
    <Page name={`Dispute challan ${id}`} back={{ to: `/challans/${id}`, children: 'Back to the challan' }}>
      <Show of={challan}>
        {(c) => (isOpen(c) && !c.dispute ? <Form id={c.id} me={me} /> : <Navigate to={`/challans/${id}`} replace />)}
      </Show>
    </Page>
  );
}

function Form({ id, me }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [reason, setReason] = useState(REASONS[0]);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [send, { busy, error, clear }] = useAction(async () => {
    if (text.trim().length < 8) {
      throw missing('Write one or two sentences, so the officer knows what to check.', 'text');
    }
    await call(`userdisputes/submit/${me}/`, { form: formOf({ violation_id: id, reason, text, file }) });
    navigate('/disputes', { replace: true });
    toast('Sent. An officer will answer here.');
  });
  return (
    <>
      <h1>What is wrong with this challan?</h1>
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <fieldset className="stack tight">
          <legend className="vh">Reason</legend>
          {REASONS.map((one) => (
            <Pick key={one} name="reason" checked={reason === one} onChange={() => setReason(one)}>
              {one}
            </Pick>
          ))}
        </fieldset>
        <Field
          as="textarea"
          label="Tell the officer more"
          maxLength={2000}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            clear();
          }}
          error={error?.field === 'text' && error.message}
        />
        <FileField label="Photo or paper, if you have one" file={file} onChange={setFile} />
        {error && !error.field && (
          <p className="err" role="alert">
            {error.message}
          </p>
        )}
        <button className="btn full" disabled={busy}>
          {busy ? 'Sending…' : 'Send to an officer'}
        </button>
        <p className="sub small">You don’t have to pay while an officer is looking at it.</p>
      </form>
    </>
  );
}
