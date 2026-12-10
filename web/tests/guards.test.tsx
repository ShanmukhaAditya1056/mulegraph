import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const authState = { user: null as unknown, isVerified: false, loading: false };
vi.mock('../src/contexts/AuthContext', () => ({ useAuth: () => authState }));

import ProtectedRoute from '../src/components/ProtectedRoute';
import GuestGuard from '../src/components/GuestGuard';

const set = (s: Partial<typeof authState>) => Object.assign(authState, { user: null, isVerified: false, loading: false }, s);

const app = (start: string) =>
  render(
    <MemoryRouter initialEntries={[start]}>
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<p>Dashboard page</p>} />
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

  it('let verified investigators in', () => {
    set({ user: { uid: 'u' }, isVerified: true });
    app('/dashboard');
    expect(screen.getByText('Dashboard page')).toBeInTheDocument();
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
