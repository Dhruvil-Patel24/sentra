import { useId, useState } from 'react';
import { Icon } from '@sentra/shared';

const LARGEST = 10 * 1024 * 1024;

/** Choosing one picture or PDF. The server checks type and size again. */
export function FileField({ label, error, file, onChange }) {
  const id = useId();
  const [tooBig, setTooBig] = useState(false);
  const wrong = tooBig ? 'That file is over 10 MB. Choose a smaller one.' : error;

  const choose = (event) => {
    const [chosen] = event.target.files;
    if (!chosen) return;
    setTooBig(chosen.size > LARGEST);
    onChange(chosen.size > LARGEST ? null : chosen);
  };
  return (
    <div className="field">
      <span className="lab" id={`${id}-name`}>
        {label}
      </span>
      <label className="btn quiet full">
        <Icon name={file ? 'file' : 'photo'} />
        <span className="filename">{file ? file.name : 'Choose a file'}</span>
        <input
          type="file"
          className="vh"
          // Not image/*: phones then turn their own formats into JPEG
          accept="image/jpeg,image/png,image/webp,application/pdf"
          aria-labelledby={`${id}-name`}
          aria-describedby={`${id}-more`}
          onChange={choose}
        />
      </label>
      <p id={`${id}-more`} className={wrong ? 'err' : 'hint'} role={wrong ? 'alert' : undefined}>
        {wrong || 'JPG, PNG or PDF, up to 10 MB'}
      </p>
    </div>
  );
}
