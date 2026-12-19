import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { io } from 'socket.io-client';
import { Alert, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { Plain, Shell } from './components/Shell';
import SignIn from './pages/SignIn';
import VerifyEmail from './pages/VerifyEmail';
import ReportForm from './pages/ReportForm';
import MyReports from './pages/MyReports';
import CheckRecipient from './pages/CheckRecipient';
import Profile from './pages/Profile';
import PhoneVerify from './pages/PhoneVerify';
import Notifications from './pages/Notifications';
import { API_ORIGIN, CUSTOMER_API } from './lib/api';
import { auth } from './lib/firebase';

/** What each state of the sign-in shows. Only a verified, active customer reaches the app. */
export default function App() {
  const { status, logout, refreshCustomer } = useAuth();
  const [unread, setUnread] = useState(0);
  const [version, setVersion] = useState(0); // bumped by a live notice, so the open page reloads
  const onRead = useCallback(() => setUnread(0), []);
  useEffect(() => {
    if (status !== 'ready') return;
    const count = () => { axios.get(`${CUSTOMER_API}/notifications`).then((r) => setUnread(r.data.unread)).catch(() => undefined); };
    count();
    const socket = io(API_ORIGIN, { auth: (send) => { auth.currentUser?.getIdToken().then((token) => send({ token })); } });
    socket.on('notification', () => { count(); setVersion((v) => v + 1); });
    return () => { socket.disconnect(); };
  }, [status]);
  if (status === 'loading') return <Plain><Stack sx={{ alignItems: 'center' }}><CircularProgress aria-label="Loading" /></Stack></Plain>;
  if (status === 'signed_out') return <Routes><Route path="*" element={<SignIn />} /></Routes>;
  if (status === 'unverified') return <VerifyEmail />;
  if (status === 'staff') return (
    <Plain>
      <Stack spacing={2} data-testid="staff-account-notice">
        <Typography variant="h5">This is the customer portal</Typography>
        <Alert severity="info">You signed in with a staff account. Staff use the MuleGraph staff application.</Alert>
        <Button variant="outlined" onClick={logout}>Sign out</Button>
      </Stack>
    </Plain>
  );
  if (status === 'disabled') return (
    <Plain>
      <Stack spacing={2} data-testid="account-disabled-notice">
        <Typography variant="h5">Account deactivated</Typography>
        <Alert severity="warning">This account has been deactivated. Your complaints and records are kept as required.</Alert>
        <Button variant="outlined" onClick={logout}>Sign out</Button>
      </Stack>
    </Plain>
  );
  if (status === 'error') return (
    <Plain>
      <Stack spacing={2} data-testid="service-error">
        <Typography variant="h5">Service unavailable</Typography>
        <Alert severity="error">We could not reach the service. Nothing has been changed.</Alert>
        <Button variant="contained" onClick={refreshCustomer}>Try again</Button>
        <Button onClick={logout}>Sign out</Button>
      </Stack>
    </Plain>
  );
  return (
    <Routes>
      <Route element={<Shell unread={unread} />}>
        <Route index element={<Navigate to="/report" replace />} />
        <Route path="report" element={<ReportForm />} />
        <Route path="reports" element={<MyReports />} />
        <Route path="check" element={<CheckRecipient />} />
        <Route path="notifications" element={<Notifications version={version} onRead={onRead} />} />
        <Route path="phone" element={<PhoneVerify />} />
        <Route path="profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
