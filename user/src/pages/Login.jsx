/*
 * Signing in and signing up start the same way: mobile number, then the code. Only somebody new is asked for a name
 * and licence, and only somebody who switched the face check on sees the camera.
 */
import { useEffect, useReducer, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import {
  Field,
  Icon,
  Logo,
  Note,
  Page,
  call,
  missing,
  signIn,
  updateSession,
  useAction,
  useApi,
  useSession,
} from '@sentra/shared';
import { FaceCheck } from '../Face.jsx';

const GAP = 30; // seconds between two codes. The server holds to it as well.
const SAMPLE = '98765 43210'; // the first person in seed_demo.py

const prettyMobile = (digits) => `${digits.slice(0, 5)} ${digits.slice(5)}`;

export default function Login() {
  const session = useSession();
  const from = useLocation().state?.from || '/';
  const [mobile, setMobile] = useState('');
  const [sent, setSent] = useState(null); // the last code: {mobile, at, minutes, demo_code?}
  const [step, setStep] = useState('mobile'); // mobile, code, register
  const [ticket, setTicket] = useState('');

  if (session?.ask_face) return <FaceCheck onDone={() => updateSession({ ask_face: false })} />;
  if (session) return <Navigate to={from} replace />;

  async function sendCode() {
    const digits = mobile.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (digits.length !== 10) throw missing('Enter a 10-digit mobile number.', 'mobile');
    // Back to this page and on again: the code from a moment ago still works
    const fresh = sent?.mobile === digits && Date.now() - sent.at < GAP * 1000;
    if (!fresh) {
      const reply = await call('userlogin/send-otp/', { json: { mobile_number: digits } });
      setSent({ ...reply, mobile: digits, at: Date.now() });
    }
    setStep('code');
  }

  function enter({ token, user, ticket: newcomer }) {
    if (newcomer) {
      setTicket(newcomer);
      setStep('register');
    } else signIn({ token, ...user, ask_face: user.face_check });
  }

  return (
    <main className="login">
      {step === 'mobile' && <Mobile value={mobile} onChange={setMobile} onSend={sendCode} />}
      {step === 'code' && <Code sent={sent} onAgain={sendCode} onBack={() => setStep('mobile')} onDone={enter} />}
      {step === 'register' && <Register ticket={ticket} onBack={() => setStep('mobile')} onDone={enter} />}
    </main>
  );
}

function Mobile({ value, onChange, onSend }) {
  const [send, { busy, error, clear }] = useAction(onSend);
  const { data } = useApi('health/');
  return (
    <Page name="Sign in">
      <Logo big />
      <h1>See and settle your traffic challans</h1>
      <p className="sub">Look at the photo, pay the fine, or tell us if we got it wrong.</p>
      <Form busy={busy} button={busy ? 'Sending…' : 'Send code'} onSubmit={send}>
        <Field
          label="Mobile number"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={16}
          className="mobile"
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            clear();
          }}
          error={error?.message}
        />
      </Form>
      <p className="sub small">New here? The same steps create your account.</p>
      {data?.sample_data && (
        <Note tone="amber" icon="alert" title="Sample data is loaded">
          <p>{SAMPLE} is the number of an invented rider with challans.</p>
          <button className="link" onClick={() => onChange(SAMPLE)}>
            Fill in this number
          </button>
        </Note>
      )}
    </Page>
  );
}

function Code({ sent, onAgain, onBack, onDone }) {
  const [code, setCode] = useState('');
  const left = useSecondsLeft(sent.at + GAP * 1000);
  const [check, { busy, error, clear }] = useAction(async (digits) => {
    if (digits.length !== 6) throw missing('The code has 6 digits.');
    try {
      onDone(await call('userlogin/verify-otp/', { json: { mobile_number: sent.mobile, code: digits } }));
    } catch (problem) {
      setCode('');
      throw problem;
    }
  });
  const [again, sending] = useAction(async () => {
    clear();
    setCode('');
    await onAgain();
  });

  const type = (event) => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits) clear();
    if (digits.length === 6) check(digits);
  };
  return (
    <Page name="Enter the code">
      <button className="link back" onClick={onBack}>
        <Icon name="back" />
        Change number
      </button>
      <h1>Enter the 6-digit code</h1>
      <p className="sub">
        {sent.demo_code ? 'For' : 'We sent it to'} {prettyMobile(sent.mobile)}. It works for {sent.minutes} minutes.
      </p>
      {sent.demo_code && (
        <Note tone="amber" icon="alert" title={`Demo: your code is ${sent.demo_code}`}>
          <p>This server sends no text messages, so the code is shown here.</p>
        </Note>
      )}
      <Form busy={busy} button={busy ? 'Checking…' : 'Continue'} onSubmit={() => check(code)}>
        <Field
          label="Code"
          hideLabel
          inputMode="numeric"
          autoComplete="one-time-code"
          className="otp"
          autoFocus
          value={code}
          onChange={type}
          error={(error || sending.error)?.message}
        />
      </Form>
      {left > 0 ? (
        <p className="sub">Send a new code in {left} s</p>
      ) : (
        <button className="link back" disabled={sending.busy} onClick={again}>
          Send a new code
        </button>
      )}
    </Page>
  );
}

function Register({ ticket, onBack, onDone }) {
  const [name, setName] = useState('');
  const [licence, setLicence] = useState('');
  const [send, { busy, error }] = useAction(async () => {
    if (!name.trim()) throw missing('Write your name as on your licence.', 'name');
    if (!licence.trim()) throw missing('Write the licence number as on the card.', 'dl_number');
    onDone(await call('userlogin/register/', { json: { ticket, name, dl_number: licence } }));
  });
  const wrong = (field) => error?.field === field && error.message;
  return (
    <Page name="Create your account">
      <button className="link back" onClick={onBack}>
        <Icon name="back" />
        Change number
      </button>
      <h1>Create your account</h1>
      <p className="sub">Your number is confirmed. Two more things, and you’re in.</p>
      <Form busy={busy} button={busy ? 'One moment…' : 'Create account'} onSubmit={send}>
        <Field
          label="Your name"
          autoComplete="name"
          autoFocus
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={wrong('name')}
        />
        <Field
          label="Driving licence number"
          hint="As on the card, for example GJ01 20190001234"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck="false"
          maxLength={24}
          value={licence}
          onChange={(event) => setLicence(event.target.value)}
          error={wrong('dl_number')}
        />
        {error && !error.field && (
          <p className="err" role="alert">
            {error.message}
          </p>
        )}
      </Form>
    </Page>
  );
}

const Form = ({ busy, button, onSubmit, children }) => (
  <form
    className="stack"
    noValidate
    onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}
  >
    {children}
    <button className="btn full" disabled={busy}>
      {button}
    </button>
  </form>
);

/** Whole seconds until this time, counted down once a second. */
function useSecondsLeft(time) {
  const [, tick] = useReducer((n) => n + 1, 0);
  const left = Math.max(0, Math.ceil((time - Date.now()) / 1000));
  const running = left > 0;
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [running]);
  return left;
}
