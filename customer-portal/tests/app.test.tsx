import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material';

// Firebase Auth is replaced: each test decides who is signed in.
interface FakeUser { uid: string; email: string; emailVerified: boolean; getIdToken: () => Promise<string>; reload: () => Promise<void> }
const fake = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('firebase/auth', () => {
  const noop = async () => undefined;
  return {
    onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => { queueMicrotask(() => cb(fake.user)); return () => undefined; },
    signOut: noop, signInWithEmailAndPassword: noop, createUserWithEmailAndPassword: noop, sendEmailVerification: noop,
    sendPasswordResetEmail: noop, updateProfile: noop,
  };
});

// The captcha widget talks to Cloudflare, which a test cannot reach: this stand-in hands over a token at once.
import App from '../src/App';
import ReportForm, { fileProblem } from '../src/pages/ReportForm';
import MyReports from '../src/pages/MyReports';
import { AuthProvider } from '../src/contexts/AuthContext';
import { theme } from '../src/theme';
import { auth } from '../src/lib/firebase';

const user = (verified: boolean): FakeUser => ({ uid: 'u1', email: 'a@test.local', emailVerified: verified, getIdToken: async () => 't', reload: async () => undefined });
const wrap = (ui: React.ReactElement, path = '/') => render(
  <ThemeProvider theme={theme}><MemoryRouter initialEntries={[path]}><AuthProvider>{ui}</AuthProvider></MemoryRouter></ThemeProvider>
);
const apiError = (status: number, code: string, error = 'x') => Object.assign(new Error('fail'), { isAxiosError: true, response: { status, data: { error, code } } });

const signIn = (u: FakeUser | null) => { fake.user = u; (auth as { currentUser: unknown }).currentUser = u; };
// The captcha widget talks to Cloudflare, which a test cannot reach: this stand-in hands over a token at once.
beforeEach(() => {
  vi.restoreAllMocks(); signIn(null);
  (window as unknown as { turnstile: unknown }).turnstile = { render: (_el: unknown, o: { callback: (t: string) => void }) => { o.callback('tok'); return 'w1'; }, remove: () => undefined };
});

describe('Customer portal states', () => {
  it('shows the sign-in form when nobody is signed in, with the simulated banner', async () => {
    wrap(<App />);
    expect(await screen.findByTestId('submit-auth')).toBeInTheDocument();
    expect(screen.getByTestId('simulated-banner')).toHaveTextContent(/not an official complaint channel/i);
  });

  it('asks an unverified email to verify before anything else', async () => {
    signIn(user(false));
    const get = vi.spyOn(axios, 'get');
    wrap(<App />);
    expect(await screen.findByTestId('verify-email')).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled(); // no customer data is requested before verification
  });

  it('tells a staff account that this is the customer portal', async () => {
    signIn(user(true));
    vi.spyOn(axios, 'get').mockRejectedValue(apiError(403, 'staff_account'));
    wrap(<App />);
    expect(await screen.findByTestId('staff-account-notice')).toHaveTextContent(/customer portal/i);
  });

  it('makes the customer record on first sign-in when it is missing', async () => {
    signIn(user(true));
    const me = { id: 1, email: 'a@test.local', displayName: 'Asha', phone: null, phoneVerified: false, createdAt: '' };
    const get = vi.spyOn(axios, 'get')
      .mockRejectedValueOnce(apiError(403, 'not_a_customer'))
      .mockResolvedValueOnce({ data: me })
      .mockResolvedValue({ data: { accounts: [] } });
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    wrap(<App />);
    expect(await screen.findByTestId('signed-in-name')).toHaveTextContent('Asha');
    expect(post).toHaveBeenCalledWith(expect.stringContaining('/api/auth/customer/register-complete'), {});
    expect(get).toHaveBeenCalled();
  });

  it('shows a retry, not fake data, when the service is down', async () => {
    signIn(user(true));
    vi.spyOn(axios, 'get').mockRejectedValue(Object.assign(new Error('Network Error'), { isAxiosError: true }));
    wrap(<App />);
    expect(await screen.findByTestId('service-error')).toBeInTheDocument();
  });
});

const BANKS = { data: { banks: [{ id: 1, name: 'SBI', other: false }, { id: 2, name: 'Other / not sure', other: true }] } };
const verified = { id: 1, email: 'a@test.local', displayName: 'Asha', phone: '+919000011111', phoneVerified: true, createdAt: '' };

describe('Report form', () => {
  const fill = async (u: ReturnType<typeof userEvent.setup>, skip: string[] = []) => {
    await screen.findByTestId('input-bank');
    await screen.findByRole('option', { name: 'SBI' });
    await u.selectOptions(screen.getByTestId('input-bank'), 'SBI');
    if (!skip.includes('utr')) await u.type(screen.getByTestId('input-utr'), 'UTR123456');
    await u.type(screen.getByTestId('input-amount'), '5000');
    await u.type(screen.getByTestId('input-paid-at'), '2026-12-01T10:30');
    await u.type(screen.getByTestId('input-sender'), 'asha@oksbi');
    await u.type(screen.getByTestId('input-receiver'), 'scam@okaxis');
    await u.selectOptions(screen.getByTestId('input-scam'), 'Fake customer care');
    if (!skip.includes('declaration')) await u.click(screen.getByTestId('input-declaration'));
  };
  const open = () => { signIn(user(true)); vi.spyOn(axios, 'get').mockImplementation(async (url: string) => (url.endsWith('/banks') ? BANKS : { data: verified })); return wrap(<App />, '/report'); };

  it('sends a customer with no verified phone to verify it first', async () => {
    signIn(user(true));
    vi.spyOn(axios, 'get').mockImplementation(async (url: string) => (url.endsWith('/banks') ? BANKS : { data: { ...verified, phone: null, phoneVerified: false } }));
    wrap(<App />, '/report');
    expect(await screen.findByTestId('send-phone-code')).toBeInTheDocument();
  });

  it('cannot be submitted until everything is filled, the declaration is ticked and the captcha is done', async () => {
    open();
    const u = userEvent.setup();
    await screen.findByTestId('submit-report');
    expect(screen.getByTestId('submit-report')).toBeDisabled();
    await fill(u, ['declaration']);
    expect(screen.getByTestId('submit-report')).toBeDisabled();
    await u.click(screen.getByTestId('input-declaration'));
    expect(screen.getByTestId('submit-report')).toBeEnabled();
  });

  it('files the report with an Idempotency-Key and the captcha token, then shows the reference', async () => {
    open();
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { ref: 'MG-C-2026-ABC123', duplicate: false } });
    const u = userEvent.setup();
    await fill(u);
    await u.click(screen.getByTestId('submit-report'));
    expect(await screen.findByTestId('report-ref')).toHaveTextContent('MG-C-2026-ABC123');
    const [url, body, config] = post.mock.calls[0];
    expect(url).toMatch(/\/api\/customer\/reports$/);
    expect(body).toMatchObject({ bank_org_id: 1, utr: 'UTR123456', amount: 5000, scam_type: 'customer_care', declaration: true, captcha_token: 'tok' });
    expect((config as { headers: Record<string, string> }).headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByTestId('report-done').textContent).toMatch(/does not freeze/i);
  });

  it('shows the server reason and keeps what was typed when the report is refused', async () => {
    open();
    vi.spyOn(axios, 'post').mockRejectedValue(apiError(429, 'x', 'At most 3 reports a day. Try again tomorrow.'));
    const u = userEvent.setup();
    await fill(u);
    await u.click(screen.getByTestId('submit-report'));
    expect(await screen.findByTestId('report-error')).toHaveTextContent('At most 3 reports a day');
    expect(screen.getByTestId('input-utr')).toHaveValue('UTR123456');
  });

  it('keeps the saved report and offers a retry when a screenshot fails to upload', async () => {
    open();
    const post = vi.spyOn(axios, 'post').mockResolvedValueOnce({ data: { ref: 'MG-C-2026-ZZZ999' } }).mockRejectedValueOnce(apiError(413, 'x', 'The file is over 5 MB.')).mockResolvedValueOnce({ data: {} });
    const u = userEvent.setup();
    await fill(u);
    await u.upload(screen.getByTestId('input-files'), new File([new Uint8Array(10)], 'shot.png', { type: 'image/png' }));
    await u.click(screen.getByTestId('submit-report'));
    expect(await screen.findByTestId('upload-failed')).toHaveTextContent('shot.png');
    await u.click(screen.getByTestId('retry-upload'));
    await waitFor(() => expect(screen.queryByTestId('upload-failed')).toBeNull());
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('checks files before upload', () => {
    expect(fileProblem({ name: 'a.exe', size: 10, type: 'application/x-msdownload' })).toMatch(/only PNG/);
    expect(fileProblem({ name: 'big.png', size: 6 * 1024 * 1024, type: 'image/png' })).toMatch(/over 5 MB/);
    expect(fileProblem({ name: 'ok.pdf', size: 1000, type: 'application/pdf' })).toBeNull();
  });
});

describe('My reports', () => {
  const r = (over: object) => ({ ref: 'MG-C-2026-AAAAAA', status: 'received', bank: 'SBI', utr: 'UTR1', amount: 5000, scamType: 'other', submittedAt: '2026-12-01T10:00:00Z', files: 0, canWithdraw: false, ...over });

  it('shows one plain status per report and nothing internal', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: { reports: [r({ canWithdraw: true }), r({ ref: 'MG-C-2026-BBBBBB', status: 'not_accepted' })] } });
    wrap(<MyReports />);
    expect(await screen.findByTestId('status-MG-C-2026-AAAAAA')).toHaveTextContent('Waiting for your bank');
    expect(screen.getByTestId('status-MG-C-2026-BBBBBB')).toHaveTextContent('Not accepted');
    expect(document.body.textContent).not.toMatch(/trust|L0|L1|match|score|reason/i);
  });

  it('withdraws a report', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: { reports: [r({ canWithdraw: true })] } });
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    wrap(<MyReports />);
    await userEvent.setup().click(await screen.findByTestId('withdraw-MG-C-2026-AAAAAA'));
    expect(post.mock.calls[0][0]).toMatch(/\/reports\/MG-C-2026-AAAAAA\/withdraw$/);
  });

  it('says so when there are no reports', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: { reports: [] } });
    wrap(<MyReports />);
    expect(await screen.findByTestId('no-reports')).toBeInTheDocument();
  });
});
