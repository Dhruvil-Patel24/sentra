/* The way an officer works, from the sign-in to the decision about a dispute. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';
import { challan, fail, fakeServer, signedIn } from '@sentra/shared/test';
import App from '../src/App.jsx';

const STATS = {
  waiting: { cases: 2, disputes: 1, papers: 0, cameras_offline: 0 },
  today: { riders: 100, bare: 12, issued: 3, paid: 1500 },
  hours: [
    { hour: 9, riders: 60, bare: 8 },
    { hour: 10, riders: 40, bare: 4 },
  ],
};
const DAYS = Array.from({ length: 14 }, (_, n) => ({
  day: `2026-12-${String(n + 1).padStart(2, '0')}`,
  riders: n,
  bare: 0,
}));
const RATES = {
  rates: [
    { offence: 'no_helmet', label: 'No helmet', amount: 500 },
    { offence: 'triple_riding', label: 'Three or more on a two-wheeler', amount: 100 },
    { offence: 'speeding', label: 'Over the speed limit', amount: 1000 },
  ],
  days_to_pay: 30,
  days_to_late_fee: 180,
};
const REASONS = [
  'A helmet is worn',
  'The rider wears a turban',
  'The plate can’t be read',
  'Not a two-wheeler',
  'Not clear',
];
const BASE = {
  'GET dashboard/stats/': STATS,
  'GET dashboard/violation-trends/': { days: DAYS },
  'GET livefeed/cameras/': { cameras: [] },
  'GET rates/': RATES,
};

function open(path, answers = {}) {
  const server = fakeServer({ ...BASE, ...answers });
  window.history.replaceState(null, '', path);
  render(<App />);
  return { server, user: userEvent.setup() };
}

describe('Signing in', () => {
  test('every page asks for a sign-in first, and comes back to the same page after it', async () => {
    const { server, user } = open('/challans?status=paid', {
      'POST authentication/login/': { token: 'new', hours: 8, officer: { name: 'Asha' } },
      'GET penalty/data/': { challans: [], counts: { all: 0 }, page: 1, pages: 1 },
    });
    expect(screen.getByRole('heading', { name: 'Sign in to the control room' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Officer ID'), 'asha');
    await user.type(screen.getByLabelText('Password'), 'right password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Challans' })).toBeInTheDocument();
    expect(window.location.search).toBe('?status=paid');
    await waitFor(() => expect(server.asked('GET penalty/data/')).not.toHaveLength(0));
    expect(server.asked('GET penalty/data/')[0].headers.Authorization).toBe('Bearer new');
  });

  test('a wrong password and a server that is off are two different messages', async () => {
    const { server, user } = open('/login', {
      'POST authentication/login/': fail(401, 'Wrong ID or password.', 'wrong_login'),
    });
    await user.type(screen.getByLabelText('Officer ID'), 'asha');
    await user.type(screen.getByLabelText('Password'), 'x{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong ID or password.');

    server.set('POST authentication/login/', 'down');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Can’t reach the server'));
  });

  test('when the token has ended, the page goes back to the sign-in', async () => {
    signedIn();
    open('/challans', { 'GET penalty/data/': fail(401, 'Your sign-in has ended. Sign in again.', 'signed_out') });
    expect(await screen.findByRole('heading', { name: 'Sign in to the control room' })).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
  });
});

describe('Overview', () => {
  test('shows what is waiting, and says so when there is no data', async () => {
    signedIn();
    open('/', { 'GET dashboard/violation-trends/': { days: DAYS.map((d) => ({ ...d, riders: 0 })) } });
    expect(await screen.findByRole('link', { name: '2 cases to review' })).toHaveAttribute('href', '/review');
    expect(screen.getByRole('link', { name: '1 dispute to answer' })).toBeInTheDocument();
    expect(screen.getByText('12%')).toBeInTheDocument();
    expect(await screen.findByText(/No riders counted in the last 14 days/)).toBeInTheDocument();
    expect(await screen.findByText(/No road camera is added yet/)).toBeInTheDocument();
  });

  test('one part that fails does not empty the page', async () => {
    signedIn();
    open('/', { 'GET dashboard/violation-trends/': fail(500, 'Something went wrong on the server.', 'server') });
    expect(await screen.findByText('Something went wrong on the server.')).toBeInTheDocument();
    expect(screen.getByText('Riders checked', { selector: 'dt' })).toBeInTheDocument();
  });
});

describe('Review', () => {
  const first = challan({ id: 'SN-1', status: 'waiting', owner: { name: 'Kiran Parmar', vehicle_type: 'Scooter' } });
  const second = challan({ id: 'SN-2', status: 'waiting', plate: '' });
  const answers = {
    'GET livedetection/violations/': { cases: [first, second], total: 2, reasons: REASONS },
    'GET documents/vehicle/GJ05CD5678/': fail(404, 'There is no record for this number plate.', 'not_found'),
  };

  test('A issues the challan, and the message offers to undo it', async () => {
    signedIn();
    const { server, user } = open('/review', answers);
    expect(await screen.findByText('Registered to Kiran Parmar, scooter')).toBeInTheDocument();
    server.set('POST livedetection/process-violation/', { id: 'SN-1', status: 'unpaid', owner: 'Kiran Parmar' });
    server.set('GET livedetection/violations/', { cases: [second], total: 1, reasons: REASONS });
    await user.keyboard('a');

    expect(await screen.findByText('Challan SN-1 issued to Kiran Parmar.')).toBeInTheDocument();
    const sent = () => server.asked('POST livedetection/process-violation/').map((c) => c.sent);
    expect(sent()).toEqual([{ id: 'SN-1', action: 'approve', plate: 'GJ 01 AB 1234', offences: ['no_helmet'] }]);
    expect(await screen.findByLabelText('Number plate')).toHaveValue(''); // the next case, whose plate was not read

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent()[1]).toEqual({ id: 'SN-1', action: 'undo' }));
  });

  test('pressing A twice does not issue the next case, which nobody has looked at', async () => {
    signedIn();
    const next = challan({ id: 'SN-3', status: 'waiting' });
    const { server, user } = open('/review', {
      ...answers,
      'GET livedetection/violations/': { cases: [first, next], total: 2, reasons: REASONS },
      'POST livedetection/process-violation/': { id: 'SN-1', status: 'unpaid', owner: 'Kiran Parmar' },
    });
    expect(await screen.findByText('₹500', { selector: 'b' })).toBeInTheDocument();
    server.set('GET livedetection/violations/', { cases: [next], total: 1, reasons: REASONS });
    await user.keyboard('a');
    await screen.findByText('Challan SN-1 issued to Kiran Parmar.');
    await user.keyboard('a');
    expect(server.asked('POST livedetection/process-violation/')).toHaveLength(1);
  });

  test('typing in the plate box is never a shortcut, and the server’s complaint is shown at the box', async () => {
    signedIn();
    const { server, user } = open('/review/SN-2', {
      ...answers,
      'POST livedetection/process-violation/': fail(400, 'Type the number plate, or reject the case.', 'wrong_input', {
        field: 'plate',
      }),
    });
    const box = await screen.findByLabelText('Number plate');
    await user.click(screen.getByRole('button', { name: /Issue challan/ }));
    expect(await screen.findByText('Type the number plate, or reject the case.')).toBeInTheDocument();
    expect(box).toHaveFocus();
    await user.type(box, 'gj05cd5678 ar');
    expect(server.asked('POST livedetection/process-violation/')).toHaveLength(1);
    await user.clear(box);
    await user.type(box, 'gj05cd5678');
    expect(await screen.findByText(/Not registered in Sentra/)).toBeInTheDocument();
  });

  test('R asks for a reason before it rejects', async () => {
    signedIn();
    const { server, user } = open('/review/SN-1', { ...answers, 'POST livedetection/process-violation/': {} });
    await screen.findByLabelText('Number plate');
    await user.keyboard('r');
    expect(server.asked('POST livedetection/process-violation/')).toHaveLength(0);
    await user.click(await screen.findByLabelText('Not a two-wheeler'));
    await user.click(screen.getByRole('button', { name: 'Reject case' }));
    await waitFor(() =>
      expect(server.asked('POST livedetection/process-violation/')[0].sent).toEqual({
        id: 'SN-1',
        action: 'reject',
        reason: 'Not a two-wheeler',
      }),
    );
  });
});

describe('Challans', () => {
  const page = {
    challans: [challan(), challan({ id: 'SN-1002', status: 'overdue' })],
    counts: { all: 2, overdue: 1 },
    page: 1,
    pages: 3,
  };

  test('the search box keeps its focus and asks the server once, after the last key', async () => {
    signedIn();
    const { server, user } = open('/challans', { 'GET penalty/data/': page });
    const box = await screen.findByLabelText('Search challans');
    await screen.findByLabelText('Challan SN-1001, GJ 01 AB 1234');
    await user.type(box, 'kiran');
    await waitFor(() => expect(server.asked('GET penalty/data/').at(-1).query.search).toBe('kiran'));
    expect(box).toHaveFocus();
    expect(server.asked('GET penalty/data/').map((c) => c.query.search)).toEqual(['', 'kiran']);
    await waitFor(() => expect(window.location.search).toBe('?search=kiran'));
  });

  test('a filter and a page go to the server, and a new filter starts at page 1', async () => {
    signedIn();
    const { server, user } = open('/challans', { 'GET penalty/data/': page });
    await user.click(await screen.findByRole('button', { name: 'Older' }));
    await waitFor(() => expect(server.asked('GET penalty/data/').at(-1).query.page).toBe('2'));
    await user.click(screen.getByRole('button', { name: /Overdue/ }));
    await waitFor(() =>
      expect(server.asked('GET penalty/data/').at(-1).query).toEqual({ search: '', status: 'overdue', page: '1' }),
    );
  });

  test('cancelling asks first', async () => {
    signedIn();
    const { server, user } = open('/challans/SN-1001', {
      'GET penalty/details/SN-1001/': { ...challan(), open_dispute: null },
      'POST penalty/cancel/SN-1001/': { ...challan({ status: 'cancelled' }), open_dispute: null },
    });
    await user.click(await screen.findByRole('button', { name: 'Cancel this challan' }));
    expect(server.asked('POST penalty/cancel/SN-1001/')).toHaveLength(0);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel challan' }));
    expect(await screen.findByText('Nothing due')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send a reminder' })).not.toBeInTheDocument();
  });
});

test('a dispute can’t be decided without a reply', async () => {
  signedIn();
  const dispute = {
    id: 'D-101',
    reason: 'I was wearing a helmet',
    text: 'My helmet is black.',
    status: 'waiting',
    reply: '',
    by: 'Kiran Parmar',
    at: new Date().toISOString(),
    decided_at: null,
    file: null,
    challan: challan({ status: 'disputed' }),
  };
  const { server, user } = open('/disputes', {
    'GET userdisputes/history/': { disputes: [dispute] },
    'POST userdisputes/decide/D-101/': { id: 'D-101', status: 'kept' },
  });
  await user.click(await screen.findByRole('button', { name: 'Keep the challan' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Write a short reply');
  expect(server.asked('POST userdisputes/decide/D-101/')).toHaveLength(0);

  await user.type(screen.getByLabelText('Reply to the owner'), 'Two frames show no helmet.');
  await user.click(screen.getByRole('button', { name: 'Keep the challan' }));
  await waitFor(() =>
    expect(server.asked('POST userdisputes/decide/D-101/')[0].sent).toEqual({
      accept: false,
      reply: 'Two frames show no helmet.',
    }),
  );
});

describe('Model', () => {
  const EMPTY = {
    in_use: null,
    versions: [],
    sure: 0.7,
    enough: 0.05,
    right: null,
    caught: null,
    goal: 0.9,
    opens_cases: false,
    photos: { photos: 0, boxes: { rider: 0, helmet: 0, no_helmet: 0, plate: 0 }, sides: { train: 0, val: 0, test: 0 } },
    boxes_wanted: 1500,
    reads_plates: true,
    training: null,
  };
  const card = {
    name: 'helmet-v1',
    trained_at: '2026-12-25T10:00:00Z',
    photos: { train: 500, val: 90, test: 100 },
    classes: [{ name: 'no_helmet', precision: 0.94, recall: 0.8, map50: 0.91, boxes: 140 }],
    curve: { sure: [0.3, 0.6, 0.7, 0.9], right: [0.7, 0.85, 0.94, 0.99], caught: [0.95, 0.9, 0.8, 0.4] },
  };

  test('says that no model is trained instead of showing a number', async () => {
    signedIn();
    open('/model', { 'GET livedetection/model/': EMPTY });
    expect(await screen.findByText('The helmet model is not trained yet')).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  test('the slider shows what a lower level costs before it is saved', async () => {
    signedIn();
    const model = { ...EMPTY, in_use: card, versions: [card], right: 0.94, caught: 0.8, opens_cases: true };
    const { server, user } = open('/model', {
      'GET livedetection/model/': model,
      'POST livedetection/model/': { ...model, sure: 0.6, right: 0.85, opens_cases: false },
    });
    expect(await screen.findByText('Meets the goal')).toBeInTheDocument();
    const slider = screen.getByLabelText('At least 70% sure');
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(slider, '60');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(screen.getByText(/Below the goal/)).toBeInTheDocument();
    expect(screen.getByText(/about 85 are right/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Use 60% from now on' }));
    await waitFor(() => expect(server.asked('POST livedetection/model/')[0].sent).toEqual({ sure: 0.6 }));
  });
});

test('an unknown address says so', async () => {
  signedIn();
  open('/nowhere');
  expect(await screen.findByRole('heading', { name: 'There is no page here' })).toBeInTheDocument();
});
