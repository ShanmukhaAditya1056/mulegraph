import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';

vi.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ profile: { id: 1, role: 'admin', active: true } }) }));
vi.mock('../src/lib/firebase', () => ({ auth: {} }));

import Admin from '../src/pages/Admin';

const person = (id: number, email: string, role: string | null, orgId: number | null) => ({ id, email, name: email.split('@')[0], role, orgId, orgName: null, active: true, createdAt: '2026-12-01' });
const USERS = [person(2, 'new@x.test', null, null), person(1, 'me@x.test', 'admin', 7), person(3, 'ann@x.test', 'investigator', 8)];
const ORGS = [
  { id: 7, name: 'Default organisation', type: 'bank', upiHandles: [], isDefault: true, accounts: 1200, users: 1 },
  { id: 8, name: 'Axis', type: 'bank', upiHandles: ['okaxis'], isDefault: false, accounts: 5, users: 1 },
];

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(axios, 'get').mockImplementation(async (url: string) => ({ data: url.endsWith('/users') ? { users: USERS } : { organizations: ORGS } }));
});

describe('Admin page', () => {
  it('lists users and organisations, and marks who is waiting', async () => {
    render(<Admin />);
    expect(await screen.findByTestId('admin-waiting-new@x.test')).toHaveTextContent('Waiting');
    expect(screen.queryByTestId('admin-waiting-ann@x.test')).toBeNull();
    expect(screen.getByTestId('admin-org-row-8')).toHaveTextContent('@okaxis');
  });

  it('gives someone new a role in the default organisation', async () => {
    const patch = vi.spyOn(axios, 'patch').mockResolvedValue({ data: person(2, 'new@x.test', 'investigator', 7) });
    render(<Admin />);
    fireEvent.change(await screen.findByTestId('admin-role-new@x.test'), { target: { value: 'investigator' } });
    await waitFor(() => expect(screen.queryByTestId('admin-waiting-new@x.test')).toBeNull());
    expect(patch.mock.calls[0][0]).toMatch(/\/api\/admin\/users\/2$/);
    expect(patch.mock.calls[0][1]).toEqual({ role: 'investigator', orgId: 7 });
  });

  it('does not let an Admin change their own role or access', async () => {
    render(<Admin />);
    expect(await screen.findByTestId('admin-role-me@x.test')).toBeDisabled();
    expect(screen.getByTestId('admin-active-me@x.test')).toBeDisabled();
    expect(screen.getByTestId('admin-role-ann@x.test')).toBeEnabled();
  });

  it("shows the API's reason when a change is refused, and keeps the old value", async () => {
    vi.spyOn(axios, 'patch').mockRejectedValue({ response: { data: { error: 'No such organisation.' } } });
    render(<Admin />);
    fireEvent.click(await screen.findByTestId('admin-active-ann@x.test'));
    expect(await screen.findByTestId('admin-error')).toHaveTextContent('No such organisation.');
    expect(screen.getByTestId('admin-active-ann@x.test')).toBeChecked();
  });

  it('creates an organisation from comma-separated handles', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    render(<Admin />);
    await screen.findByTestId('admin-org-row-8');
    fireEvent.click(screen.getByTestId('admin-org-create'));
    fireEvent.change(screen.getByTestId('admin-org-name'), { target: { value: 'HDFC' } });
    fireEvent.change(screen.getByTestId('admin-org-handles'), { target: { value: '@okhdfcbank, hdfc' } });
    fireEvent.click(screen.getByTestId('admin-org-submit'));
    await waitFor(() => expect(screen.queryByTestId('admin-org-name')).toBeNull());
    expect(post.mock.calls[0][1]).toEqual({ name: 'HDFC', type: 'bank', upiHandles: ['@okhdfcbank', 'hdfc'] });
  });
});
