import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Switch, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { Plus } from 'lucide-react';
import { API_ORIGIN } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_NAMES, type Profile, type Role } from '../lib/roles';
import { PageHeader, Panel, Tag } from '../components/ui';
import { monoText } from '../theme';
import DeletionRequests from '../components/DeletionRequests';

type Org = { id: number; name: string; type: 'bank' | 'agency'; upiHandles: string[]; isDefault: boolean; accounts: number; users: number };
type UserRow = Omit<Profile, 'uid'>;

const url = (path: string) => `${API_ORIGIN}/api/admin${path}`;
const reason = (err: any, fallback: string): string => err?.response?.data?.error ?? fallback;
const EMPTY = { name: '', type: 'bank', upiHandles: '' };

const Admin: React.FC = () => {
  const { profile } = useAuth();
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<number | null>(null);
  const [form, setForm] = useState<typeof EMPTY | null>(null); // null: dialog closed
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    try {
      const [u, o] = await Promise.all([axios.get(url('/users'), { withCredentials: true }), axios.get(url('/organizations'), { withCredentials: true })]);
      setUsers(u.data.users);
      setOrgs(o.data.organizations);
    } catch (err) {
      setError(reason(err, "Couldn't load users and organisations. Reload the page to try again."));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const change = async (user: UserRow, body: Partial<Pick<UserRow, 'role' | 'orgId' | 'active'>>) => {
    setSaving(user.id);
    setError('');
    try {
      const res = await axios.patch(url(`/users/${user.id}`), body, { withCredentials: true });
      setUsers((list) => list!.map((u) => (u.id === user.id ? res.data : u)));
    } catch (err) {
      setError(reason(err, `Couldn't save the change for ${user.name}. Try again.`));
    } finally {
      setSaving(null);
    }
  };

  // Everyone with a role needs an organisation; someone new starts in the default one.
  const setRole = (user: UserRow, role: Role | null) => change(user, { role, orgId: user.orgId ?? orgs.find((o) => o.isDefault)?.id ?? null });

  const createOrg = async () => {
    setFormError('');
    try {
      const upiHandles = form!.upiHandles.split(/[\s,]+/).filter(Boolean);
      await axios.post(url('/organizations'), { ...form!, upiHandles }, { withCredentials: true });
      setForm(null);
      load();
    } catch (err) {
      setFormError(reason(err, "Couldn't create the organisation. Try again."));
    }
  };

  return (
    <Box>
      <PageHeader title="Admin" titleTestId="admin-heading" description="Who may use MuleGraph, what they may do, and whose accounts they see. Every change is recorded." />
      {error && <Alert data-testid="admin-error" severity="error" sx={{ mb: 2.5 }}>{error}</Alert>}

      <Panel flush title="Users" description="People waiting for a role come first. Changes work at once." sx={{ mb: 2.5 }}>
        <TableContainer>
          <Table data-testid="admin-users-table" sx={{ minWidth: 860 }}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ pl: 3 }}>User</TableCell>
                <TableCell>Role</TableCell>
                <TableCell>Organisation</TableCell>
                <TableCell>Joined</TableCell>
                <TableCell sx={{ pr: 3 }}>Access</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {users?.map((u) => {
                const me = u.id === profile?.id; // an Admin cannot lock themselves out
                const busy = saving === u.id;
                return (
                  <TableRow key={u.id} data-testid={`admin-user-${u.email}`}>
                    <TableCell sx={{ pl: 3 }}>
                      <Typography variant="subtitle2">{u.name}{me && ' (you)'}</Typography>
                      <Typography variant="caption" component="div">{u.email}</Typography>
                    </TableCell>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <TextField
                          select size="small" value={u.role ?? ''} disabled={me || busy}
                          onChange={(e) => setRole(u, (e.target.value || null) as Role | null)}
                          slotProps={{ select: { native: true }, htmlInput: { 'data-testid': `admin-role-${u.email}`, 'aria-label': `Role of ${u.name}` } }}
                        >
                          <option value="">No role</option>
                          {Object.entries(ROLE_NAMES).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
                        </TextField>
                        {!u.role && u.active && <Tag tone="ochre" testId={`admin-waiting-${u.email}`}>Waiting</Tag>}
                      </Box>
                    </TableCell>
                    <TableCell>
                      <TextField
                        select size="small" value={u.orgId ?? ''} disabled={busy}
                        onChange={(e) => change(u, { orgId: Number(e.target.value) })}
                        slotProps={{ select: { native: true }, htmlInput: { 'data-testid': `admin-org-${u.email}`, 'aria-label': `Organisation of ${u.name}` } }}
                      >
                        {u.orgId === null && <option value="" disabled>None</option>}
                        {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                      </TextField>
                    </TableCell>
                    <TableCell sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{new Date(u.createdAt).toLocaleDateString()}</TableCell>
                    <TableCell sx={{ pr: 3, whiteSpace: 'nowrap' }}>
                      <Switch
                        size="small" checked={u.active} disabled={me || busy} onChange={(e) => change(u, { active: e.target.checked })}
                        slotProps={{ input: { 'data-testid': `admin-active-${u.email}`, 'aria-label': `Access for ${u.name}` } as React.InputHTMLAttributes<HTMLInputElement> }}
                      />
                      {u.active ? 'On' : 'Disabled'}
                    </TableCell>
                  </TableRow>
                );
              })}
              {!users && !error && (
                <TableRow><TableCell colSpan={5} align="center" sx={{ py: 6, color: 'text.secondary' }}>Loading users...</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Panel>

      <Panel
        flush
        title="Organisations"
        description="Accounts belong to the organisation whose UPI handle they pay from. All others belong to the default one."
        actions={<Button data-testid="admin-org-create" variant="contained" size="small" startIcon={<Plus size={16} />} onClick={() => { setForm(EMPTY); setFormError(''); }}>New organisation</Button>}
      >
        <TableContainer>
          <Table data-testid="admin-orgs-table">
            <TableHead>
              <TableRow>
                <TableCell sx={{ pl: 3 }}>Name</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>UPI handles</TableCell>
                <TableCell align="right">Accounts</TableCell>
                <TableCell align="right" sx={{ pr: 3 }}>Users</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {orgs.map((o) => (
                <TableRow key={o.id} data-testid={`admin-org-row-${o.id}`}>
                  <TableCell sx={{ pl: 3, fontWeight: 600 }}>{o.name} {o.isDefault && <Tag>Default</Tag>}</TableCell>
                  <TableCell>{o.type === 'bank' ? 'Bank' : 'Agency'}</TableCell>
                  <TableCell sx={{ ...monoText, fontSize: '0.8125rem' }}>{o.upiHandles.map((h) => `@${h}`).join(', ') || '—'}</TableCell>
                  <TableCell align="right">{o.accounts.toLocaleString()}</TableCell>
                  <TableCell align="right" sx={{ pr: 3 }}>{o.users}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Panel>

      <DeletionRequests />

      <Dialog data-testid="admin-org-dialog" open={form !== null} onClose={() => setForm(null)} maxWidth="sm" fullWidth>
        <DialogTitle>New organisation</DialogTitle>
        {form && (
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {formError && <Alert data-testid="admin-org-error" severity="error">{formError}</Alert>}
            <TextField label="Name" sx={{ mt: 1 }} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} slotProps={{ htmlInput: { 'data-testid': 'admin-org-name' } }} />
            <TextField label="Type" select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} slotProps={{ select: { native: true }, htmlInput: { 'data-testid': 'admin-org-type' } }}>
              <option value="bank">Bank</option>
              <option value="agency">Agency</option>
            </TextField>
            <TextField
              label="UPI handles" placeholder="okaxis, axl" value={form.upiHandles} onChange={(e) => setForm({ ...form, upiHandles: e.target.value })}
              helperText="Separate with commas. Accounts in the default organisation that pay from these handles move to the new one."
              slotProps={{ htmlInput: { 'data-testid': 'admin-org-handles' } }}
            />
          </DialogContent>
        )}
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button data-testid="admin-org-cancel" onClick={() => setForm(null)} sx={{ color: 'text.secondary' }}>Cancel</Button>
          <Button data-testid="admin-org-submit" variant="contained" onClick={createOrg}>Create organisation</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default Admin;
