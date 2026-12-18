import React, { useState } from 'react';
import { Box, Card, CardContent, Typography, Button, Alert, alpha } from '@mui/material';
import { CloudOff, Hourglass, LogOut, RefreshCw, UserX } from 'lucide-react';
import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { tokens, fonts } from '../theme';
import Rosette from '../components/Guilloche';

const STATES = {
  waiting: {
    icon: <Hourglass size={24} />,
    title: 'Waiting for an Admin',
    body: 'Your account is ready, but an Admin has to give you a role before you can see any payments or cases. Ask them to open the Admin page and find your email address.',
  },
  disabled: {
    icon: <UserX size={24} />,
    title: 'Your account is disabled',
    body: 'An Admin has turned off your access to MuleGraph. Contact them if you think this is a mistake.',
  },
  customer: {
    icon: <UserX size={24} />,
    title: 'This is the staff application',
    body: 'You signed in with a bank customer account. Customers use the MuleGraph customer portal instead.',
  },
  failed: {
    icon: <CloudOff size={24} />,
    title: "We couldn't check your access",
    body: 'MuleGraph did not answer. Check your connection, then try again.',
  },
};

/** Shown instead of every signed-in page to people who have no role, are disabled, or whose access could not be loaded. */
const AccessPending: React.FC<{ state: keyof typeof STATES }> = ({ state }) => {
  const { user, refreshProfile } = useAuth();
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const { icon, title, body } = STATES[state];

  const check = async () => {
    setChecking(true);
    await refreshProfile(); // with a role, ProtectedRoute replaces this page
    setChecking(false);
    setChecked(true);
  };

  return (
    <Box data-testid={`access-${state}`} sx={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', bgcolor: 'background.default', px: 2 }}>
      <Card sx={{ maxWidth: 460, width: '100%' }}>
        <CardContent sx={{ p: { xs: 3, sm: 4.5 } }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 4 }}>
            <Rosette size={26} />
            <Typography sx={{ fontFamily: fonts.display, fontWeight: 700 }}>MuleGraph</Typography>
          </Box>
          <Box sx={{ width: 48, height: 48, borderRadius: 1, display: 'grid', placeItems: 'center', bgcolor: alpha(tokens.thread, 0.08), color: tokens.thread, mb: 2.5 }}>
            {icon}
          </Box>
          <Typography data-testid="access-title" variant="h5" component="h1" sx={{ mb: 1.5 }}>{title}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>{body}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mb: 3.5 }}>
            You are signed in as <strong data-testid="access-email">{user?.email}</strong>.
          </Typography>

          {checked && !checking && <Alert data-testid="access-message" severity="info" sx={{ mb: 3 }}>Nothing has changed yet.</Alert>}

          <Button data-testid="access-check" variant="contained" fullWidth sx={{ py: 1.25, mb: 3 }} startIcon={<RefreshCw size={18} />} disabled={checking} onClick={check}>
            {checking ? 'Checking...' : 'Check again'}
          </Button>
          <Button data-testid="access-sign-out" variant="text" startIcon={<LogOut size={16} />} onClick={() => signOut(auth)} sx={{ color: 'text.secondary', px: 0 }}>
            Sign out and switch account
          </Button>
        </CardContent>
      </Card>
    </Box>
  );
};

export default AccessPending;
