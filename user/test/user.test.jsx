/* The way a citizen uses the app, from the code to the receipt. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { challan as sample, fail, fakeServer, signedIn } from '@sentra/shared/test';
import App from '../src/App.jsx';

const ME = 'USR-1';
const inDays = (days) => new Date(Date.now() + days * 864e5).toISOString();
const challan = (more) => ({ ...sample(more), is_new: false, dispute: null, ...more });
const paper = (more) => ({ state: 'checked', expires_at: inDays(400), reason: '', file: '/api/media/paper/', ...more });
const vehicle = (more = {}) => ({
  vehicle_id: 'VEH-1',
  plate: 'GJ01AB1234',
  vehicle_type: 'Scooter',
  confirmed: true,
  papers: { rc: paper(), insurance: paper(), puc: paper() },
  overdue: null,
  ...more,
});
const KIRAN = { user_id: ME, name: 'Kiran', face_check: false };
const NOTHING = {
  [`GET userviolations/history/${ME}/`]: { challans: [] },
  [`GET uservehicles/list/${ME}/`]: { vehicles: [vehicle()] },
  [`GET userdashboard/messages/${ME}/`]: { messages: [] },
};

function open(path, answers = {}, who = KIRAN) {
  const server = fakeServer({ ...NOTHING, ...answers });
  if (who) signedIn(who);
  window.history.replaceState(null, '', path);
  render(<App />);
  return { server, user: userEvent.setup() };
}

describe('Signing in', () => {
  const SEND = 'POST userlogin/send-otp/';
  const VERIFY = 'POST userlogin/verify-otp/';

  async function askForCode(answers) {
    const { server, user } = open('/vehicles', { [SEND]: { sent: true, minutes: 5 }, ...answers }, null);
    await user.type(screen.getByLabelText('Mobile number'), '98765 43210{Enter}');
    return { server, user, box: await screen.findByLabelText('Code') };
  }

  test('a number and a code are enough, and the page that was asked for opens', async () => {
    const { server, user, box } = await askForCode({ [VERIFY]: { token: 'new', user: KIRAN } });
    expect(server.asked(SEND)[0].sent).toEqual({ mobile_number: '9876543210' });
    expect(screen.queryByText(/Demo/)).not.toBeInTheDocument();

    await user.type(box, '123456'); // the sixth digit sends it
    expect(await screen.findByRole('heading', { name: 'Your vehicles' })).toBeInTheDocument();
    expect(server.asked(VERIFY).map((call) => call.sent)).toEqual([{ mobile_number: '9876543210', code: '123456' }]);
    await waitFor(() =>
      expect(server.asked(`GET uservehicles/list/${ME}/`)[0]?.headers.Authorization).toBe('Bearer new'),
    );
  });

  test('a number that is too short is not sent', async () => {
    const { server, user } = open('/', {}, null);
    await user.type(screen.getByLabelText('Mobile number'), '98765{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a 10-digit mobile number.');
    expect(server.asked(SEND)).toHaveLength(0);
  });

  test('a wrong code empties the box, and going back does not ask for a second code', async () => {
    const { server, user, box } = await askForCode({
      [SEND]: { sent: true, minutes: 5, demo_code: '654321' },
      [VERIFY]: fail(400, 'That is not the right code. You have 2 more tries.', 'wrong_code'),
    });
    expect(screen.getByText('Demo: your code is 654321')).toBeInTheDocument();
    await user.type(box, '111111');
    expect(await screen.findByRole('alert')).toHaveTextContent('You have 2 more tries.');
    expect(box).toHaveValue('');

    await user.click(screen.getByRole('button', { name: 'Change number' }));
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText('Demo: your code is 654321')).toBeInTheDocument();
    expect(server.asked(SEND)).toHaveLength(1);
  });

  test('somebody new gives a name and a licence, and the server’s complaint is shown at the right box', async () => {
    const REGISTER = 'POST userlogin/register/';
    const { server, user, box } = await askForCode({
      [VERIFY]: { new: true, ticket: 'a-ticket' },
      [REGISTER]: fail(400, 'Write the licence number as on the card.', 'wrong_input', { field: 'dl_number' }),
    });
    await user.type(box, '123456');
    await user.type(await screen.findByLabelText('Your name'), 'Kiran');
    await user.type(screen.getByLabelText('Driving licence number'), 'x{Enter}');
    await waitFor(() => expect(screen.getByLabelText('Driving licence number')).toBeInvalid());

    server.set(REGISTER, { token: 'new', user: KIRAN });
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: 'Your vehicles' })).toBeInTheDocument();
    expect(server.asked(REGISTER)[1].sent).toEqual({ ticket: 'a-ticket', name: 'Kiran', dl_number: 'x' });
  });
});

describe('Face check', () => {
  const FACE = 'POST userlogin/face-login/';
  const stop = vi.fn();
  const withCamera = () => {
    vi.stubGlobal('navigator', {
      ...window.navigator,
      userAgent: 'test',
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockReturnValue();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['a picture'])));
  };
  afterEach(() => vi.unstubAllGlobals());

  test('is shown once after the code, and nobody is locked out without a camera', async () => {
    const { user } = open('/', {}, { ...KIRAN, ask_face: true });
    expect(await screen.findByText(/Browsers allow a camera only on https/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip, the code is enough' }));
    expect(await screen.findByText('Nothing to pay')).toBeInTheDocument();
  });

  test('keeps looking until the person is found, then says how alike the two faces are', async () => {
    withCamera();
    const found = { size: [640, 480], box: [200, 100, 160, 200], score: 0.94, needed: 0.363 };
    const answers = [
      fail(400, 'No face was found.', 'no_face'),
      { ...found, same: false, likeness: 0.2 },
      { ...found, same: true, likeness: 0.71 },
    ];
    const { server, user } = open('/', { [FACE]: () => answers.shift() }, { ...KIRAN, ask_face: true });
    expect(await screen.findByText('No face was found.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'It’s you' }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText('71%')).toBeInTheDocument();
    expect(screen.getByText('Face 94%')).toBeInTheDocument();
    expect(screen.getByText('36% or more is needed.')).toBeInTheDocument();
    expect(server.asked(FACE)).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Nothing to pay')).toBeInTheDocument();
    expect(stop).toHaveBeenCalled(); // the camera is off again
  });

  test('is switched on with one picture and off with one click', async () => {
    withCamera();
    const SAVE = 'POST userlogin/update-face/';
    const REMOVE = 'DELETE userlogin/update-face/';
    const profile = { ...KIRAN, mobile_number: '9876543210', dl_number: 'GJ01 •••42', vehicles: 1 };
    const { server, user } = open('/profile', {
      [`GET userdashboard/profile/${ME}/`]: profile,
      [SAVE]: { size: [640, 480], box: [200, 100, 160, 200], score: 0.97, face_check: true },
      [REMOVE]: { face_check: false },
    });
    const box = await screen.findByRole('checkbox', { name: /Face check after the code/ });
    expect(box).not.toBeChecked();
    await user.click(box);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use this picture' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Use this picture' }));
    expect(await screen.findByText('Face 97%')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(box).toBeChecked();

    await user.click(box);
    await waitFor(() => expect(server.asked(REMOVE)).toHaveLength(1));
    expect(box).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Log out' }));
    expect(await screen.findByLabelText('Mobile number')).toBeInTheDocument();
  });
});

describe('The first page', () => {
  test('says what is due, and sorts the challans', async () => {
    open('/', {
      [`GET userviolations/history/${ME}/`]: {
        challans: [
          challan({ id: 'SN-1', is_new: true }),
          challan({ id: 'SN-2', status: 'overdue', amounts: { fine: 500, late: 10000, total: 10500 } }),
          challan({ id: 'SN-3', status: 'disputed' }),
          challan({ id: 'SN-4', status: 'paid' }),
        ],
      },
    });
    expect(await screen.findByText('₹11,000')).toBeInTheDocument();
    expect(screen.getByText('2 challans, 1 overdue')).toBeInTheDocument();
    const group = (name) => within(screen.getByRole('heading', { name }).parentElement).getAllByRole('link');
    expect(group('Open').map((link) => link.getAttribute('href'))).toEqual(['/challans/SN-1', '/challans/SN-2']);
    expect(group('Open')[0]).toHaveTextContent('New');
    expect(group('Being checked')).toHaveLength(1);
    expect(group('Settled')).toHaveLength(1);
  });

  test('never says “nothing to pay” about a vehicle that nobody has confirmed', async () => {
    open('/', {
      [`GET uservehicles/list/${ME}/`]: {
        vehicles: [vehicle({ confirmed: false, papers: { rc: null, insurance: null, puc: null } })],
      },
    });
    expect(await screen.findByText('GJ 01 AB 1234 is not confirmed yet')).toBeInTheDocument();
    expect(screen.queryByText('Nothing to pay')).not.toBeInTheDocument();
  });

  test('without a vehicle it asks for one first', async () => {
    open('/', { [`GET uservehicles/list/${ME}/`]: { vehicles: [] } });
    expect(await screen.findByRole('heading', { name: 'Add your vehicle first' })).toBeInTheDocument();
  });

  test('warns about the paper that ends first', async () => {
    const papers = {
      rc: paper(),
      insurance: paper({ expires_at: inDays(12) }),
      puc: paper({ expires_at: inDays(-3) }),
    };
    open('/', { [`GET uservehicles/list/${ME}/`]: { vehicles: [vehicle({ papers })] } });
    expect(await screen.findByText('PUC has expired')).toBeInTheDocument();
    expect(screen.getByText('GJ 01 AB 1234, and 1 more paper needs care')).toBeInTheDocument();
  });

  test('a message goes away when it is read', async () => {
    const MESSAGES = `userdashboard/messages/${ME}/`;
    const { server, user } = open('/', {
      [`GET ${MESSAGES}`]: { messages: [{ id: 'm1', text: 'Please upload the PUC paper.', about: {}, at: inDays(0) }] },
      [`POST ${MESSAGES}`]: { messages: [] },
    });
    expect(await screen.findByText('Please upload the PUC paper.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark as read' }));
    await waitFor(() => expect(screen.queryByText('Please upload the PUC paper.')).not.toBeInTheDocument());
    expect(server.asked(`POST ${MESSAGES}`)[0].sent).toEqual({ id: 'm1' });
  });
});

describe('One challan', () => {
  const DETAILS = `GET userviolations/details/${ME}/SN-1001/`;

  test('is paid once, also when the button is pressed twice', async () => {
    const PAY = `POST userviolations/pay/${ME}/`;
    const paid = challan({ status: 'paid', paid_at: inDays(0), paid_how: 'Net banking' });
    let answer;
    const { server, user } = open('/challans/SN-1001', {
      [DETAILS]: challan(),
      [PAY]: () => new Promise((done) => (answer = done)),
    });
    await user.click(await screen.findByRole('link', { name: 'Pay ₹500' }));
    expect(await screen.findByText('This is a demo payment. No money moves.')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Net banking'));
    await user.dblClick(screen.getByRole('button', { name: 'Pay ₹500' }));
    expect(screen.getByRole('button', { name: 'Paying…' })).toBeDisabled();

    server.set(DETAILS, paid);
    await act(async () => answer(paid));
    expect(await screen.findByRole('button', { name: 'Download receipt' })).toBeInTheDocument();
    expect(screen.getByText(/Paid by net banking on today/)).toBeInTheDocument();
    expect(server.asked(PAY).map((call) => call.sent)).toEqual([{ violation_id: 'SN-1001', method: 'Net banking' }]);
  });

  test('is disputed with a reason and a few words', async () => {
    const SEND = `POST userdisputes/submit/${ME}/`;
    const { server, user } = open('/challans/SN-1001/dispute', {
      [DETAILS]: challan(),
      [SEND]: { id: 'D-101' },
      [`GET userdisputes/history/${ME}/`]: {
        disputes: [
          {
            id: 'D-101',
            challan: 'SN-1001',
            reason: 'I sold this vehicle',
            text: 'I sold it in May.',
            status: 'kept',
            reply: 'The register still has your name.',
            at: inDays(0),
            file: null,
          },
        ],
      },
    });
    await user.click(await screen.findByLabelText('I sold this vehicle'));
    await user.click(screen.getByRole('button', { name: 'Send to an officer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Write one or two sentences');
    expect(server.asked(SEND)).toHaveLength(0);

    await user.type(screen.getByLabelText('Tell the officer more'), 'I sold it in May.');
    const photo = new File(['x'], 'transfer.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Photo or paper, if you have one'), photo);
    await user.click(screen.getByRole('button', { name: 'Send to an officer' }));
    expect(await screen.findByRole('heading', { name: 'Your disputes' })).toBeInTheDocument();
    expect(await screen.findByText('The register still has your name.')).toBeInTheDocument();
    expect(server.asked(SEND)[0].sent).toMatchObject({
      violation_id: 'SN-1001',
      reason: 'I sold this vehicle',
      text: 'I sold it in May.',
      file: photo,
    });
  });

  test('that is paid or already disputed can’t be disputed', async () => {
    open('/challans/SN-1001/dispute', {
      [DETAILS]: challan({ dispute: { id: 'D-1', reason: 'Something else', status: 'kept', reply: 'It is you.' } }),
    });
    expect(await screen.findByText('Your dispute: Something else')).toBeInTheDocument();
    expect(screen.getByText('It is you.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pay ₹500' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'This is wrong' })).not.toBeInTheDocument();
  });

  test('of somebody else is not found, and there is nothing to try again', async () => {
    open('/challans/SN-1001', { [DETAILS]: fail(404, 'You have no challan with this number.', 'not_found') });
    expect(await screen.findByRole('alert')).toHaveTextContent('You have no challan with this number.');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

describe('Vehicles', () => {
  const LIST = `GET uservehicles/list/${ME}/`;

  test('a new vehicle needs a real number plate', async () => {
    const ADD = `POST uservehicles/add/${ME}/`;
    const { server, user } = open('/vehicles', { [ADD]: { vehicle_id: 'VEH-2', plate: 'GJ05CD5678' } });
    await user.click(await screen.findByRole('button', { name: 'Add a vehicle' }));
    await user.type(screen.getByLabelText('Number plate'), 'hello{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Write it as on the plate');
    expect(server.asked(ADD)).toHaveLength(0);

    await user.clear(screen.getByLabelText('Number plate'));
    await user.type(screen.getByLabelText('Number plate'), 'gj05 cd 5678');
    await user.selectOptions(screen.getByLabelText('Type'), 'Motorcycle');
    await user.click(screen.getByRole('button', { name: 'Add vehicle' }));
    expect(await screen.findByText('GJ 05 CD 5678 is added. Now upload its RC.')).toBeInTheDocument();
    expect(server.asked(ADD)[0].sent).toEqual({ plate: 'gj05 cd 5678', vehicle_type: 'Motorcycle' });
    expect(server.asked(LIST)).toHaveLength(2);
  });

  test('a paper is sent with the day it ends', async () => {
    const SEND = `POST uservehicles/upload-document/${ME}/`;
    const papers = { rc: paper(), insurance: paper({ expires_at: inDays(5) }), puc: paper() };
    const { server, user } = open('/vehicles', {
      [LIST]: { vehicles: [vehicle({ papers })] },
      [SEND]: { state: 'sent' },
    });
    await user.click(await screen.findByRole('button', { name: 'Upload the new paper for Insurance' }));
    await user.click(screen.getByRole('button', { name: 'Send paper' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a file first.');
    await user.upload(
      screen.getByLabelText('Photo or PDF of the paper'),
      new File(['%PDF-'], 'policy.pdf', { type: 'application/pdf' }),
    );
    await user.type(screen.getByLabelText('Valid until'), '2030-05-01');
    await user.click(screen.getByRole('button', { name: 'Send paper' }));
    expect(await screen.findByText('Insurance paper sent. An officer will check it.')).toBeInTheDocument();
    expect(server.asked(SEND)[0].sent).toMatchObject({
      vehicle_id: 'VEH-1',
      kind: 'insurance',
      expires_at: '2030-05-01',
    });
  });

  test('no new PUC while a challan is overdue, and the page says why', async () => {
    const papers = { rc: paper(), insurance: paper(), puc: null };
    open('/vehicles', { [LIST]: { vehicles: [vehicle({ papers, overdue: { count: 1, total: 10500 } })] } });
    expect(await screen.findByRole('link', { name: 'Pay ₹10,500' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Upload the paper/ })).not.toBeInTheDocument();
  });
});

test('an unknown address says so', async () => {
  open('/nowhere');
  expect(await screen.findByRole('heading', { name: 'There is no page here' })).toBeInTheDocument();
});
