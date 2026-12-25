/* The parts that both apps are built from. How they look is in style.css. */
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Problem, useApi } from './api.js';
import { money, prettyPlate, when } from './format.js';
import { Icon } from './icons.jsx';

// ---------- Page ----------

/** Heading of a page, and its name in the browser tab. action stands at the right end of the heading. */
export function Page({ title, name = title, back, action, className = '', children }) {
  useEffect(() => {
    document.title = `${name} · Sentra`;
  }, [name]);
  return (
    <div className={`page ${className}`}>
      {back && <Back {...back} />}
      {title && (
        <div className="row between">
          <h1>{title}</h1>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

/** For <main ref>: after a click in the menu the new page starts at its top, also for a screen reader. */
export function usePageTop(page) {
  const main = useRef(null);
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [page]);
  return main;
}

/** The first link of every page, for people who don't use a mouse. */
export const SkipLink = () => (
  <a className="skip" href="#main">
    Skip to content
  </a>
);

/** The name of the app, written like a number plate. */
export const Logo = ({ big }) => (
  <span className={`plate${big ? ' big' : ''}`}>
    <i />
    <b>SENTRA</b>
  </span>
);

export const Back = ({ to, children }) => (
  <Link className="link back" to={to}>
    <Icon name="back" />
    {children}
  </Link>
);

/** Shown on every page while the sample data is loaded, so nobody takes it for real. */
export function SampleData() {
  const { data } = useApi('health/');
  if (!data?.sample_data) return null;
  return (
    <p className="sample" title="Loaded with: python manage.py seed_demo">
      <Icon name="alert" />
      Sample data. The people, plates and pictures are invented.
    </p>
  );
}

// ---------- Small parts ----------

export function Plate({ value, big, children }) {
  const size = big ? ' big' : '';
  if (!value) {
    return (
      <span className={`plate blank${size}`}>
        <b>{children || 'Plate not read'}</b>
      </span>
    );
  }
  return (
    <span className={`plate${size}`}>
      <i />
      <b>{prettyPlate(value)}</b>
    </span>
  );
}

export const Chip = ({ tone = '', icon, children }) => (
  <span className={`chip ${tone}`}>
    {icon && <Icon name={icon} />}
    {children}
  </span>
);

export const STATUS = {
  waiting: ['In review', 'amber', 'clock'],
  unpaid: ['Unpaid', 'amber', 'clock'],
  overdue: ['Overdue', 'red', 'alert'],
  paid: ['Paid', 'green', 'check'],
  disputed: ['Disputed', 'blue', 'disputes'],
  cancelled: ['Cancelled', '', 'x'],
};

/** Can it be paid? */
export const isOpen = ({ status }) => status === 'unpaid' || status === 'overdue';

export function StatusChip({ status }) {
  const [words, tone, icon] = STATUS[status] || [status, ''];
  return (
    <Chip tone={tone} icon={icon}>
      {words}
    </Chip>
  );
}

/** A coloured box with an icon. tone: amber, red, green or nothing. */
export const Note = ({ tone = '', icon, title, children, ...rest }) => (
  <div className={`note has ${tone}`} {...rest}>
    <Icon name={icon} />
    <b>{title}</b>
    {children}
  </div>
);

export const Empty = ({ icon, title, children, action }) => (
  <div className="empty">
    <Icon name={icon} />
    <h3>{title}</h3>
    <p>{children}</p>
    {action}
  </div>
);

export const Bar = ({ share, tone = '' }) => (
  <span className={`bar ${tone}`}>
    <i style={{ width: `${Math.min(100, share * 100)}%` }} />
  </span>
);

// ---------- Waiting and errors ----------

/** Says that something is loading, but only when it takes long enough to notice. */
export function Loading({ children = 'Loading…' }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 400);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className="sub loading" role="status">
      {late && children}
    </p>
  );
}

export const Failed = ({ error, onRetry }) => (
  <div className="note red has" role="alert">
    <Icon name="alert" />
    <b>{error.message}</b>
    {onRetry && (
      <button className="link" onClick={onRetry}>
        Try again
      </button>
    )}
  </div>
);

/**
 * The three states of a request: loading, failed, there.
 *
 *   <Show of={useApi('dashboard/stats/')}>{(stats) => <Numbers {...stats} />}</Show>
 *
 * Each part of a page has its own, so one failed request never empties the whole page.
 */
export function Show({ of: { data, error, reload }, children, loading }) {
  return (
    <>
      {error && <Failed error={error} onRetry={error.status === 404 ? null : reload} />}
      {data ? children(data) : !error && <Loading>{loading}</Loading>}
    </>
  );
}

/** For a field that has to be filled in first: throw missing('Enter your password.', 'password') */
export const missing = (message, field = '') => new Problem(message, 0, { field });

/**
 * For a button that changes something.
 *
 *   const [pay, { busy, error }] = useAction(async () => { await call(...); toast('Paid.'); });
 *
 * It can't be started twice. A Problem, from the server or thrown in here because a field is empty, ends up in error.
 */
export function useAction(work) {
  const [state, setState] = useState({ busy: false, error: null });
  const running = useRef(false);
  const run = async (...args) => {
    if (running.current) return undefined;
    running.current = true;
    setState({ busy: true, error: null });
    try {
      const result = await work(...args);
      setState({ busy: false, error: null });
      return result;
    } catch (error) {
      setState({ busy: false, error: error instanceof Problem ? error : null });
      if (!(error instanceof Problem)) throw error;
      return undefined;
    } finally {
      running.current = false;
    }
  };
  const clear = () => setState((old) => (old.error ? { ...old, error: null } : old));
  return [run, { ...state, clear }];
}

/**
 * For lists in which the next item takes the place of the one that was just decided. The second half of a double
 * click would land on it, so for a moment nothing is accepted: const { tooSoon, decided } = usePause();
 */
export function usePause(milliseconds = 700) {
  const last = useRef(-Infinity);
  return {
    tooSoon: () => performance.now() - last.current < milliseconds,
    decided: () => {
      last.current = performance.now();
    },
  };
}

// ---------- Forms ----------

/** A label with its input, hint and error, tied together for screen readers. as: 'input', 'textarea' or 'select'. */
export function Field({ label, hint, error, as: Tag = 'input', className = '', hideLabel, ref, children, ...input }) {
  const id = useId();
  const own = useRef(null);
  useEffect(() => {
    if (error) own.current?.focus();
  }, [error]);
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'vh' : undefined}>
        {label}
      </label>
      <Tag
        {...input}
        id={id}
        ref={(element) => {
          own.current = element;
          if (ref) ref.current = element;
        }}
        className={`input ${className}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-more` : undefined}
      >
        {children}
      </Tag>
      {(error || hint) && (
        <p id={`${id}-more`} className={error ? 'err' : 'hint'} role={error ? 'alert' : undefined}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

export function SearchBox({ label, ...input }) {
  const id = useId();
  return (
    <div className="search">
      <Icon name="search" />
      <label className="vh" htmlFor={id}>
        {label}
      </label>
      <input id={id} type="search" className="input" autoComplete="off" spellCheck="false" {...input} />
    </div>
  );
}

/** A row of buttons of which one is chosen. options: [[value, words, number?], ...] */
export const Segments = ({ label, options, value, onChange }) => (
  <div className="seg" role="group" aria-label={label}>
    {options.map(([key, words, number]) => (
      <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>
        {words}
        {number !== undefined && <span>{number}</span>}
      </button>
    ))}
  </div>
);

/** A checkbox or radio button in a box of its own, big enough for a thumb. */
export const Pick = ({ type = 'radio', children, ...input }) => (
  <label className="pick">
    <input type={type} {...input} />
    {children}
  </label>
);

/** Words that change after a pause of `wait` ms, for a search that asks the server. */
export function useSettled(value, wait = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value, wait]);
  return settled;
}

export function Dialog({ title, onClose, children }) {
  const box = useRef(null);
  const id = useId();
  useEffect(() => {
    const dialog = box.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={box}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        // The margin inside the dialog belongs to it. Only a click beside it closes it.
        const { left, right, top, bottom } = box.current.getBoundingClientRect();
        const { clientX: x, clientY: y } = event;
        if (event.target === box.current && (x < left || x > right || y < top || y > bottom)) onClose();
      }}
    >
      <div className="stack">
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

// ---------- Messages at the bottom of the page ----------

const Toasts = createContext(() => {});
export const useToast = () => useContext(Toasts);

/** toast('Challan SN-1048 issued.', { link: ['/challans/SN-1048', 'View'], undo: () => {...} }) */
export function ToastProvider({ children }) {
  const [shown, setShown] = useState(null);
  const toast = useCallback((words, { link, undo } = {}) => setShown({ words, link, undo }), []);
  useEffect(() => {
    if (!shown) return undefined;
    const timer = setTimeout(() => setShown(null), 9000);
    return () => clearTimeout(timer);
  }, [shown]);
  const close = () => setShown(null);
  return (
    <Toasts.Provider value={toast}>
      {children}
      <div className="toast" role="status">
        {shown && (
          <>
            <span>{shown.words}</span>
            {shown.link && (
              <Link to={shown.link[0]} onClick={close}>
                {shown.link[1]}
              </Link>
            )}
            {shown.undo && (
              <button
                onClick={() => {
                  close();
                  shown.undo();
                }}
              >
                Undo
              </button>
            )}
            <button className="close" onClick={close} aria-label="Close this message">
              <Icon name="x" />
            </button>
          </>
        )}
      </div>
    </Toasts.Provider>
  );
}

// ---------- Parts of a challan ----------

/** What it costs, part by part. For use inside <dl className="kv">. */
export function Amounts({ challan: { title, amounts, status } }) {
  const nothing = status === 'cancelled';
  return (
    <>
      <div>
        <dt>{title}</dt>
        <dd>{money(amounts.fine)}</dd>
      </div>
      {amounts.late > 0 && (
        <div>
          <dt>Not paid after 180 days</dt>
          <dd>{money(amounts.late)}</dd>
        </div>
      )}
      <div className="total">
        <dt>{{ paid: 'Paid', cancelled: 'Nothing due', disputed: 'On hold' }[status] || 'To pay'}</dt>
        <dd>{money(nothing ? 0 : amounts.total)}</dd>
      </div>
    </>
  );
}

export const History = ({ log }) => (
  <ol className="log">
    {log.map((line) => (
      <li key={line.at + line.text}>
        <b>{line.text}</b>
        <span className="sub small">{when(line.at)}</span>
      </li>
    ))}
  </ol>
);
