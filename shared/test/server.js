/*
 * A server for tests. It answers from a table and remembers what it was asked.
 *
 *   const server = fakeServer({ 'GET rates/': { rates: [] }, 'POST penalty/remind/SN-1/': fail(409, 'Already sent.') });
 *   expect(server.asked('POST penalty/remind/SN-1/')).toHaveLength(1);
 *
 * An address that is not in the table fails the test, so no page can call something that nobody thought of.
 */
import { vi } from 'vitest';
import { signIn } from '../src/api.js';

export const fail = (status, error, code = 'wrong_input', more = {}) => ({ status, body: { error, code, ...more } });

export function fakeServer(answers) {
  const calls = [];
  const table = { 'GET health/': { sample_data: false }, ...answers };
  vi.stubGlobal('fetch', async (address, { method = 'GET', headers = {}, body } = {}) => {
    const url = new URL(address, 'http://test');
    const path = url.pathname.replace('/api/', '');
    const key = `${method} ${path}`;
    const sent = body instanceof FormData ? Object.fromEntries(body) : body ? JSON.parse(body) : null;
    calls.push({ key, sent, query: Object.fromEntries(url.searchParams), headers });
    if (!(key in table)) throw new Error(`The test did not expect: ${key}`);
    const answer = typeof table[key] === 'function' ? await table[key](calls[calls.length - 1]) : table[key];
    if (answer === 'down') throw new TypeError('Failed to fetch');
    const { status = 200, body: reply = answer } = answer?.status > 99 ? answer : {};
    return new Response(JSON.stringify(reply), { status });
  });
  return {
    set: (key, answer) => {
      table[key] = answer;
    },
    asked: (key) => calls.filter((call) => call.key === key),
    calls,
  };
}

export const signedIn = (who = {}) => signIn({ token: 'a-token', name: 'Officer', ...who });

/** A challan as the server sends it. */
export const challan = (more = {}) => ({
  id: 'SN-1001',
  plate: 'GJ01AB1234',
  offences: ['no_helmet'],
  title: 'No helmet',
  status: 'unpaid',
  seen_at: new Date(Date.now() - 3600e3).toISOString(),
  place: 'SG Highway',
  due_at: new Date(Date.now() + 20 * 864e5).toISOString(),
  paid_at: null,
  paid_how: null,
  amounts: { fine: 500, late: 0, total: 500 },
  photo: {
    frame: '/api/media/frame/',
    head: '/api/media/head/',
    plate: '/api/media/plate/',
    size: [1280, 720],
    boxes: [
      { kind: 'two', box: [500, 200, 700, 600], conf: 0.95 },
      { kind: 'head', box: [560, 200, 620, 270], conf: 0.92, state: 'none' },
      { kind: 'plate', box: [560, 500, 640, 530], conf: 0.9 },
    ],
  },
  owner: null,
  confidence: 0.92,
  agree: 9,
  frames: 10,
  log: [{ at: new Date(Date.now() - 3600e3).toISOString(), text: 'Seen by the camera' }],
  ...more,
});
