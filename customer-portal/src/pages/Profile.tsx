import { PageHeader, Panel } from '../components/ui';
import { useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Divider, Stack, TextField, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { CUSTOMER_API, problem } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import PrivacyPanel from '../components/PrivacyPanel';

export default function Profile() {
  const { customer, refreshCustomer, logout } = useAuth();
  const [name, setName] = useState(customer?.displayName ?? '');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [open, setOpen] = useState(false);

  const save = async () => {
    setMsg(''); setError('');
    try { await axios.patch(`${CUSTOMER_API}/me`, { displayName: name }); await refreshCustomer(); setMsg('Saved.'); }
    catch (e) { setError(problem(e).message); }
  };
  const signOutEverywhere = async () => {
    try { await axios.post(`${CUSTOMER_API}/me/sessions/revoke`); await logout(); }
    catch (e) { setError(problem(e).message); }
  };
  const deactivate = async () => {
    try { await axios.post(`${CUSTOMER_API}/me/deactivate`); await logout(); }
    catch (e) { setError(problem(e).message); }
  };

  return (
    <Box>
      <PageHeader title="Profile" titleTestId="profile-heading" description="Your details and sign-in security." />
      <Panel sx={{ maxWidth: 560 }}><Stack spacing={3}>
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'input-profile-name', maxLength: 100 } }} />
      <TextField label="Email" value={customer?.email ?? ''} disabled />
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <TextField label="Mobile number" value={customer?.phone ?? 'Not verified'} disabled sx={{ flexGrow: 1 }} slotProps={{ htmlInput: { 'data-testid': 'profile-phone' } }} />
        {!customer?.phoneVerified && <Button component={RouterLink} to="/phone" variant="outlined" data-testid="verify-phone-link">Verify</Button>}
      </Stack>
      <Button variant="contained" onClick={save} disabled={!name.trim() || name === customer?.displayName} data-testid="save-profile">Save</Button>
      {msg && <Alert severity="success">{msg}</Alert>}
      {error && <Alert severity="error" data-testid="profile-error">{error}</Alert>}
      <Divider />
      <Typography variant="h6">Security</Typography>
      <Button variant="outlined" onClick={signOutEverywhere} data-testid="sign-out-everywhere">Sign out on all devices</Button>
      <Button variant="outlined" color="error" onClick={() => setOpen(true)} data-testid="deactivate-account">Deactivate my account</Button>
      <Dialog open={open} onClose={() => setOpen(false)}>
        <DialogTitle>Deactivate your account?</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>You will be signed out everywhere. Reports you already filed are kept as required. Type DEACTIVATE to confirm.</DialogContentText>
          <TextField fullWidth value={confirmText} onChange={(e) => setConfirmText(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'input-deactivate-confirm' } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button color="error" disabled={confirmText !== 'DEACTIVATE'} onClick={deactivate} data-testid="confirm-deactivate">Deactivate</Button>
        </DialogActions>
      </Dialog>
      </Stack></Panel>
      <PrivacyPanel />
    </Box>
  );
}
