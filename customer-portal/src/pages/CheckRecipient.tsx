import { useState } from 'react';
import axios from 'axios';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, AlertTitle, Box, Button, Stack, TextField } from '@mui/material';
import { PageHeader, Panel } from '../components/ui';
import { CUSTOMER_API, problem } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';

type Answer = { result: 'none' | 'caution' | 'high-risk'; advice: string };
const LOOK = { 'none': ['info', 'No known risk'], 'caution': ['warning', 'Be careful'], 'high-risk': ['error', 'High risk'] } as const;

/** The payer warning: what the bank would show before a payment. It never shows a score or a reason. */
export default function CheckRecipient() {
  const { customer } = useAuth();
  const [upi, setUpi] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnswer(null); setError(''); setBusy(true);
    try { setAnswer((await axios.get(`${CUSTOMER_API}/recipient-check`, { params: { upi: upi.trim() } })).data); }
    catch (err) { setError(problem(err).message); }
    finally { setBusy(false); }
  };

  return (
    <Box>
      <PageHeader title="Check before you pay" titleTestId="check-heading" description="Enter the UPI ID you are about to pay. No money moves here." />
      <Panel sx={{ maxWidth: 560 }}>
        {!customer?.phoneVerified ? (
          <Alert severity="info" action={<Button component={RouterLink} to="/phone">Verify</Button>}>Verify your mobile number to use this check.</Alert>
        ) : (
          <Stack component="form" spacing={2} onSubmit={check}>
            <TextField label="UPI ID" placeholder="name@bank" value={upi} onChange={(e) => setUpi(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'input-check-upi', maxLength: 97 } }} />
            <Button type="submit" variant="contained" disabled={busy || !upi.includes('@')} data-testid="check-submit">Check</Button>
            {error && <Alert severity="error" data-testid="check-error">{error}</Alert>}
            {answer && (
              <Alert severity={LOOK[answer.result][0]} data-testid={`check-result-${answer.result}`}>
                <AlertTitle>{LOOK[answer.result][1]}</AlertTitle>
                {answer.advice}
              </Alert>
            )}
          </Stack>
        )}
      </Panel>
    </Box>
  );
}
