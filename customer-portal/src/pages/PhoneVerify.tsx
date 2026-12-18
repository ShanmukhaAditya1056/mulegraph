import { PageHeader, Panel } from '../components/ui';
import { useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Stack, TextField } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { CUSTOMER_API, problem } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';

/** Verifies the person's own mobile number with a simulated SMS code. */
export default function PhoneVerify() {
  const { customer, refreshCustomer } = useAuth();
  const nav = useNavigate();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (customer?.phoneVerified) {
    return <Box><PageHeader title="Verify your mobile number" /><Alert severity="success" data-testid="phone-verified">Your mobile number {customer.phone} is verified.</Alert></Box>;
  }
  const start = async () => {
    setBusy(true); setError('');
    try { await axios.post(`${CUSTOMER_API}/me/phone/start`, { phone }); setSent(true); }
    catch (e) { setError(problem(e).message); } finally { setBusy(false); }
  };
  const confirm = async () => {
    setBusy(true); setError('');
    try { await axios.post(`${CUSTOMER_API}/me/phone/confirm`, { code }); await refreshCustomer(); nav('/'); }
    catch (e) { setError(problem(e).message); } finally { setBusy(false); }
  };
  return (
    <Box>
      <PageHeader title="Verify your mobile number" titleTestId="phone-heading" description="We need a verified mobile number so your bank can reach you about your report. The code comes by SMS (simulated: in this demo it is written to the server log)." />
      <Panel sx={{ maxWidth: 480 }}><Stack spacing={2}>
      <TextField label="Mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={sent} slotProps={{ htmlInput: { 'data-testid': 'input-phone', inputMode: 'tel' } }} helperText="10-digit Indian mobile number" />
      {!sent && <Button variant="contained" onClick={start} disabled={busy || phone.replace(/\D/g, '').length < 10} data-testid="send-phone-code">Send code</Button>}
      {sent && (
        <>
          <TextField label="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} slotProps={{ htmlInput: { 'data-testid': 'input-phone-code', inputMode: 'numeric' } }} />
          <Button variant="contained" onClick={confirm} disabled={busy || code.length !== 6} data-testid="confirm-phone-code">Verify</Button>
          <Button onClick={() => { setSent(false); setCode(''); }}>Use a different number</Button>
        </>
      )}
      {error && <Alert severity="error" data-testid="phone-error">{error}</Alert>}
      </Stack></Panel>
    </Box>
  );
}
