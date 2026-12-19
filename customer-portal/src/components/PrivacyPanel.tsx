import { useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Button, FormControlLabel, Stack, Switch, Typography } from '@mui/material';
import { Panel } from './ui';
import { CUSTOMER_API, problem } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';

type Request = { status: 'pending' | 'done' | 'refused'; note: string | null };

/** Email consent, a copy of the customer's data, and asking for their details to be erased. */
export default function PrivacyPanel() {
  const { customer, refreshCustomer } = useAuth();
  const [request, setRequest] = useState<Request | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { axios.get(`${CUSTOMER_API}/me/deletion`).then((r) => setRequest(r.data.request)).catch((e) => setError(problem(e).message)); }, []);

  const run = async (action: () => Promise<unknown>) => {
    setError('');
    try { await action(); } catch (e) { setError(problem(e).message); }
  };
  const consent = (emailUpdates: boolean) => run(async () => { await axios.put(`${CUSTOMER_API}/me/preferences`, { emailUpdates }); await refreshCustomer(); });
  const download = () => run(async () => {
    const r = await axios.get(`${CUSTOMER_API}/me/export`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' }));
    a.download = 'mulegraph-my-data.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  const erase = () => run(async () => { await axios.post(`${CUSTOMER_API}/me/deletion`); setRequest({ status: 'pending', note: null }); });

  return (
    <Panel sx={{ maxWidth: 560, mt: 2.5 }}><Stack spacing={2}>
      <Typography variant="h6">Privacy</Typography>
      <FormControlLabel label="Email me when something happens to a report (simulated)" control={
        <Switch checked={customer?.emailUpdates ?? false} onChange={(e) => consent(e.target.checked)} slotProps={{ input: { 'data-testid': 'privacy-email-updates' } as React.InputHTMLAttributes<HTMLInputElement> }} />
      } />
      <Button variant="outlined" onClick={download} data-testid="privacy-export">Download my data</Button>
      {request?.status === 'pending'
        ? <Alert severity="info" data-testid="privacy-deletion-status">You asked for your details to be erased. It waits while a report of yours is with the bank.</Alert>
        : <Button variant="outlined" color="error" onClick={erase} data-testid="privacy-delete">Ask to erase my details</Button>}
      {request?.status === 'refused' && <Alert severity="warning">Your last request was refused: {request.note}</Alert>}
      <Typography variant="body2" color="text.secondary">Erasing removes your name, email and phone and closes the account. Reports you filed stay with the bank.</Typography>
      {error && <Alert severity="error" data-testid="privacy-error">{error}</Alert>}
    </Stack></Panel>
  );
}
