import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Field, Logo, Page, call, missing, signIn, useAction, useSession } from '@sentra/shared';

export default function Login() {
  const session = useSession();
  const from = useLocation().state?.from || '/';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [send, { busy, error }] = useAction(async () => {
    if (!username.trim()) throw missing('Enter your officer ID.', 'username');
    if (!password) throw missing('Enter your password.', 'password');
    const { token, hours, officer } = await call('authentication/login/', { json: { username, password } });
    signIn({ token, name: officer.name }, hours);
  });
  if (session) return <Navigate to={from} replace />;

  const submit = (event) => {
    event.preventDefault();
    send();
  };
  return (
    <main className="login">
      <Page name="Sign in">
        <Logo big />
        <h1>Sign in to the control room</h1>
        <form className="stack" onSubmit={submit} noValidate>
          <Field
            label="Officer ID"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            error={error?.field === 'username' && error.message}
          />
          <Field
            label="Password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            error={error?.field === 'password' && error.message}
          />
          {error && !error.field && (
            <p className="err" role="alert">
              {error.message}
            </p>
          )}
          <button className="btn full" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </Page>
    </main>
  );
}
