import React, { useState } from 'react';
import { Box, Card, CardContent, Typography, Button, Alert, alpha } from '@mui/material';
import { Mail, CheckCircle, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../lib/firebase';
import { sendEmailVerification, signOut } from 'firebase/auth';
import { useAuth } from '../contexts/AuthContext';
import { tokens, fonts } from '../theme';
import Rosette from '../components/Guilloche';

const VerifyEmail: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [resendDisabled, setResendDisabled] = useState(false);
  const [message, setMessage] = useState('');

  const checkVerificationStatus = async () => {
    if (auth.currentUser) {
      if (await refreshUser()) {
        navigate('/dashboard');
      } else {
        setMessage('Email is not verified yet. Please check your inbox or spam folder.');
      }
    }
  };

  const handleResend = async () => {
    if (auth.currentUser) {
      try {
        await sendEmailVerification(auth.currentUser);
        setMessage('Verification email sent!');
        setResendDisabled(true);
        setTimeout(() => setResendDisabled(false), 60000); // 60 seconds timeout
      } catch (error: any) {
        setMessage('Error sending email: ' + error.message);
      }
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    navigate('/login');
  };

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', bgcolor: 'background.default', px: 2 }}>
      <Card sx={{ maxWidth: 460, width: '100%' }}>
        <CardContent sx={{ p: { xs: 3, sm: 4.5 } }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 4 }}>
            <Rosette size={26} />
            <Typography sx={{ fontFamily: fonts.display, fontWeight: 700 }}>MuleGraph</Typography>
          </Box>
          <Box sx={{ width: 48, height: 48, borderRadius: 1, display: 'grid', placeItems: 'center', bgcolor: alpha(tokens.thread, 0.08), color: tokens.thread, mb: 2.5 }}>
            <Mail size={24} />
          </Box>
          <Typography variant="h5" component="h1" sx={{ mb: 1.5 }}>Verify your email</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mb: 3.5 }}>
            We've sent an email to <strong data-testid="verify-email-address">{user?.email || 'your address'}</strong>. Please click the link inside to verify your account and gain access to the dashboard.
          </Typography>

          {message && <Alert data-testid="verify-email-message" severity="info" sx={{ mb: 3 }}>{message}</Alert>}

          <Button
            data-testid="verify-email-check"
            variant="contained"
            color="primary"
            fullWidth
            sx={{ py: 1.25, mb: 1.5 }}
            startIcon={<CheckCircle size={18} />}
            onClick={checkVerificationStatus}
          >
            Check Verification Status
          </Button>

          <Button
            data-testid="verify-email-resend"
            variant="outlined"
            fullWidth
            sx={{ py: 1.25, mb: 3 }}
            disabled={resendDisabled}
            onClick={handleResend}
          >
            {resendDisabled ? 'Wait 60s to resend' : 'Resend Verification Email'}
          </Button>

          <Button
            data-testid="verify-email-sign-out"
            variant="text"
            startIcon={<LogOut size={16} />}
            onClick={handleSignOut}
            sx={{ color: 'text.secondary', px: 0 }}
          >
            Sign out and switch account
          </Button>
        </CardContent>
      </Card>
    </Box>
  );
};

export default VerifyEmail;
