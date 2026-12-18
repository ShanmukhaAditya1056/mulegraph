import { useState } from 'react';
import { Alert, Box, Button, Stack, Typography, alpha } from '@mui/material';
import { CheckCircle, LogOut, Mail } from 'lucide-react';
import { tokens } from '../theme';
import { sendEmailVerification } from 'firebase/auth';
import { useAuth } from '../contexts/AuthContext';
import { Plain } from '../components/Shell';

export default function VerifyEmail() {
  const { user, refreshUser, logout } = useAuth();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const check = async () => {
    setBusy(true); setMsg('');
    try { if (!(await refreshUser())) setMsg('Your email is not verified yet. Open the link we sent, then try again.'); }
    catch { setMsg('Could not check right now. Try again.'); }
    finally { setBusy(false); }
  };
  const resend = async () => {
    if (!user) return;
    try { await sendEmailVerification(user); setMsg('Verification email sent again.'); }
    catch { setMsg('Could not send it now. Wait a minute and try again.'); }
  };
  return (
    <Plain>
      <Box data-testid="verify-email">
        <Box sx={{ width: 48, height: 48, borderRadius: 1, display: 'grid', placeItems: 'center', bgcolor: alpha(tokens.thread, 0.08), color: tokens.thread, mb: 2.5 }}>
          <Mail size={24} />
        </Box>
        <Typography variant="h5" component="h1" sx={{ mb: 1.5 }}>Verify your email</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 3.5 }}>
          We sent an email to <strong>{user?.email || 'your address'}</strong>. Click the link inside to verify your account, then come back here.
        </Typography>
        {msg && <Alert severity="info" data-testid="verify-message" sx={{ mb: 3 }}>{msg}</Alert>}
        <Stack>
          <Button variant="contained" fullWidth sx={{ py: 1.25, mb: 1.5 }} startIcon={<CheckCircle size={18} />} onClick={check} disabled={busy} data-testid="verified-button">Check Verification Status</Button>
          <Button variant="outlined" fullWidth sx={{ py: 1.25, mb: 3 }} onClick={resend} data-testid="resend-verification">Resend Verification Email</Button>
          <Button variant="text" startIcon={<LogOut size={16} />} onClick={logout} sx={{ color: 'text.secondary', px: 0, alignSelf: 'flex-start' }} data-testid="verify-sign-out">Sign out and switch account</Button>
        </Stack>
      </Box>
    </Plain>
  );
}
