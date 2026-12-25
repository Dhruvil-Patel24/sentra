import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, Field, call, useAction, useToast } from '@sentra/shared';

export default function AddCamera({ onClose, onAdded }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [camera, setCamera] = useState({ name: '', place: '', url: '' });
  const [save, { busy, error }] = useAction(async () => {
    const { id } = await call('livefeed/cameras/', { json: camera });
    await onAdded();
    navigate(`/live/${id}`);
    toast(`${camera.name} is saved.`);
    onClose();
  });
  const field = (name) => ({
    value: camera[name],
    onChange: (event) => setCamera({ ...camera, [name]: event.target.value }),
    error: error?.field === name && error.message,
  });
  return (
    <Dialog title="Add a camera" onClose={onClose}>
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Field label="Name" placeholder="For example, Paldi Cross Road" autoFocus {...field('name')} />
        <Field label="Where it points" placeholder="For example, north side, 2 lanes" {...field('place')} />
        <Field
          label="Camera address"
          placeholder="rtsp://"
          inputMode="url"
          spellCheck="false"
          hint="Copy it from the camera’s own settings page. It is stored on the server and never shown again."
          {...field('url')}
        />
        {error && !error.field && <p className="err">{error.message}</p>}
        <div className="row">
          <button className="btn" disabled={busy}>
            {busy ? 'Saving…' : 'Save camera'}
          </button>
          <button type="button" className="btn quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
