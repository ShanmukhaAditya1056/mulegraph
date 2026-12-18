import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const ready = { role: 'investigator', active: true };
const start = { user: null as unknown, isVerified: false, loading: false, profile: ready as object | null, profileFailed: false, isCustomerAccount: false, refreshProfile: vi.fn(async () => {}) };
const authState = { ...start };
vi.mock('../src/contexts/AuthContext', () => ({ useAuth: () => authState }));
vi.mock('../src/lib/firebase', () => ({ auth: {} }));

import ProtectedRoute from '../src/components/ProtectedRoute';
import GuestGuard from '../src/components/GuestGuard';
import Layout from '../src/components/Layout';
import { CASE_READERS } from '../src/lib/roles';

const set = (s: Partial<typeof authState>) => Object.assign(authState, start, s);

const app = (address: string) =>
  render(
    <MemoryRouter initialEntries={[address]}>
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<p>Dashboard page</p>} />
          <Route element={<ProtectedRoute roles={CASE_READERS} />}>
            <Route path="/cases" element={<p>Cases page</p>} />
          </Route>
          <Route path="/menu" element={<Layout />} />
        </Route>
        <Route element={<GuestGuard />}>
          <Route path="/login" element={<p>Login page</p>} />
        </Route>
        <Route path="/verify-email" element={<p>Verify email page</p>} />
      </Routes>
    </MemoryRouter>
  );

describe('Protected pages', () => {
  it('show a spinner while sign-in is being checked', () => {
    set({ loading: true });
    app('/dashboard');
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('Dashboard page')).toBeNull();
  });

  it('send signed-out visitors to the login page', () => {
    set({});
    app('/dashboard');
    expect(screen.getByText('Login page')).toBeInTheDocument();
  });

  it('send unverified accounts to verify their email', () => {
    set({ user: { uid: 'u' }, isVerified: false });
    app('/dashboard');
    expect(screen.getByText('Verify email page')).toBeInTheDocument();
  });

  it('tell a bank customer this is the staff application', () => {
    set({ user: { uid: 'u' }, isVerified: true, profile: null, profileFailed: true, isCustomerAccount: true });
    app('/dashboard');
    expect(screen.getByTestId('access-customer')).toBeInTheDocument();
    expect(screen.getByTestId('access-title')).toHaveTextContent('staff application');
    expect(screen.queryByText('Dashboard page')).toBeNull();
  });

  it('let verified investigators in', () => {
    set({ user: { uid: 'u' }, isVerified: true });
    app('/dashboard');
    expect(screen.getByText('Dashboard page')).toBeInTheDocument();
  });
});

describe('Access by role', () => {
  const signedIn = { user: { uid: 'u', email: 'u@test.local' }, isVerified: true };

  it('waits for the profile before showing anything', () => {
    set({ ...signedIn, profile: null });
    app('/dashboard');
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it.each([
    ['waiting', { profile: { role: null, active: true } }],
    ['disabled', { profile: { role: 'admin', active: false } }],
    ['failed', { profile: null, profileFailed: true }],
  ])('shows the "%s" page instead of the app, and can check again', async (state, s) => {
    set({ ...signedIn, ...s });
    app('/dashboard');
    expect(screen.getByTestId(`access-${state}`)).toHaveTextContent('u@test.local');
    expect(screen.queryByText('Dashboard page')).toBeNull();
    fireEvent.click(screen.getByTestId('access-check'));
    expect(authState.refreshProfile).toHaveBeenCalled();
    expect(await screen.findByTestId('access-message')).toBeInTheDocument();
  });

  it('keeps the app open when a later refresh fails', () => {
    set({ ...signedIn, profileFailed: true });
    app('/dashboard');
    expect(screen.getByText('Dashboard page')).toBeInTheDocument();
  });

  it.each([['investigator', 'Cases page'], ['auditor', 'Cases page'], ['bank_analyst', 'Dashboard page']])('opening /cases as %s shows "%s"', (role, page) => {
    set({ ...signedIn, profile: { role, active: true } });
    app('/cases');
    expect(screen.getByText(page)).toBeInTheDocument();
  });

  it.each([
    ['investigator', ['cases', 'evidence', 'dataset'], ['admin']],
    ['supervisor', ['cases', 'evidence', 'dataset'], ['admin']],
    ['bank_analyst', [], ['cases', 'evidence', 'dataset', 'admin']],
    ['admin', ['cases', 'evidence', 'dataset', 'admin'], []],
    ['auditor', ['cases', 'evidence'], ['dataset', 'admin']],
  ])('the menu for %s', (role, shown, hidden) => {
    set({ ...signedIn, profile: { role, active: true } });
    app('/menu');
    for (const page of ['dashboard', 'transactions', 'investigations', 'settings', ...shown]) expect(screen.getByTestId(`nav-${page}`)).toBeInTheDocument();
    for (const page of hidden) expect(screen.queryByTestId(`nav-${page}`)).toBeNull();
  });
});

describe('Login page guard', () => {
  it('sends a verified investigator straight to the dashboard', () => {
    set({ user: { uid: 'u' }, isVerified: true });
    app('/login');
    expect(screen.getByText('Dashboard page')).toBeInTheDocument();
  });

  it('shows the login page to unverified accounts', () => {
    set({ user: { uid: 'u' }, isVerified: false });
    app('/login');
    expect(screen.getByText('Login page')).toBeInTheDocument();
  });
});
