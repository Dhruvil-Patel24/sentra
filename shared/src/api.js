/*
 * Every request to the server goes through call(). One place for the address, the sign-in and the errors.
 *
 * An error is always a Problem with a sentence that can be shown as it is. Two of them are easy to mix up and need
 * different help: "Wrong ID or password" comes from the server, "Can't reach the server" means there was no answer.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

const BASE = import.meta.env.VITE_API_URL || '';
const KEY = 'sentra.session';
const UNREACHABLE = 'Can’t reach the server. Check that it is running, then try again.';

export class Problem extends Error {
  constructor(message, status = 0, { code = '', field = '', wait = 0 } = {}) {
    super(message);
    Object.assign(this, { status, code, field, wait });
  }
}

// ---------- Who is signed in ----------

let session = read();
const listeners = new Set();

function read() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY));
    return kept?.token && kept.until > Date.now() ? kept : null;
  } catch {
    return null;
  }
}

function change(next) {
  session = next;
  if (next) localStorage.setItem(KEY, JSON.stringify(next));
  else localStorage.removeItem(KEY);
  listeners.forEach((tell) => tell());
}

// Signing out in one tab signs out in the others too
window.addEventListener('storage', (event) => {
  if (event.key !== KEY && event.key !== null) return;
  session = read();
  listeners.forEach((tell) => tell());
});

function subscribe(tell) {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** who: {token, ...what the app wants to know about the person}. The server ends the token after the same hours. */
export const signIn = (who, hours = 8) => change({ ...who, until: Date.now() + hours * 3600e3 });
export const signOut = () => change(null);
export const updateSession = (more) => session && change({ ...session, ...more });
export const useSession = () => useSyncExternalStore(subscribe, () => session);

// ---------- Requests ----------

/**
 * call('penalty/data/?page=2')                     GET
 * call('userlogin/send-otp/', { json: {...} })     POST with JSON
 * call('livedetection/photo/', { form: formData }) POST with a file
 */
export async function call(path, { json, form, method, signal } = {}) {
  const token = session?.token;
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers['Content-Type'] = 'application/json';

  let reply;
  try {
    reply = await fetch(`${BASE}/api/${path}`, {
      method: method || (json || form ? 'POST' : 'GET'),
      headers,
      body: form || (json && JSON.stringify(json)),
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Problem(UNREACHABLE, 0, { code: 'unreachable' });
  }

  const data = await reply.json().catch(() => null);
  if (reply.ok && data) return data;
  // Our server always explains itself. An error without a sentence comes from what stands in front of it.
  if (!data?.error) throw new Problem(UNREACHABLE, reply.status, { code: 'unreachable' });
  if (data.code === 'signed_out' && token === session?.token) signOut();
  throw new Problem(data.error, reply.status, data);
}

/** The address of a picture or paper that came with a reply. */
export const file = (address) => (address?.startsWith('/') ? BASE + address : address);

/** A multipart form from an object. Empty values are left out. */
export function formOf(values) {
  const form = new FormData();
  Object.entries(values).forEach(([name, value]) => {
    if (value !== null && value !== undefined && value !== '') form.append(name, value);
  });
  return form;
}

/**
 * The data of one address, for a page.
 *
 *   const { data, error, loading, reload } = useApi('dashboard/stats/', { every: 15000 });
 *   useApi(null) asks for nothing.
 *
 * When the path changes, the old data stays until the new data is there, so a list does not flicker while somebody
 * types. If an update fails, the page keeps what it has and gets the error as well.
 */
export function useApi(path, { every = 0 } = {}) {
  const [state, setState] = useState({ path: null, data: null, error: null });
  const turn = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++turn.current;
    if (!path) {
      setState({ path, data: null, error: null });
      return;
    }
    try {
      const data = await call(path);
      if (mine === turn.current) setState({ path, data, error: null });
    } catch (error) {
      if (mine === turn.current) setState((old) => ({ path, data: old.path === path ? old.data : null, error }));
    }
  }, [path]);

  useEffect(() => {
    reload();
    return () => {
      turn.current++; // an answer that comes later is for a page that is gone
    };
  }, [reload]);

  useEffect(() => {
    if (!every) return undefined;
    const timer = setInterval(() => document.hidden || reload(), every);
    return () => clearInterval(timer);
  }, [every, reload]);

  const setData = useCallback((data) => {
    turn.current++; // a request that is still on its way would bring older data
    setState((old) => ({ ...old, data, error: null }));
  }, []);

  const loading = state.path !== path;
  return { data: state.data, error: loading ? null : state.error, loading, reload, setData };
}
