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

/** What each state of the sign-in shows. Only a verified, active customer reaches the app. */
export default function App() {
  const { status, logout, refreshCustomer } = useAuth();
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
      <Route element={<Shell />}>
        <Route index element={<Navigate to="/report" replace />} />
        <Route path="report" element={<ReportForm />} />
        <Route path="reports" element={<MyReports />} />
        <Route path="check" element={<CheckRecipient />} />
        <Route path="phone" element={<PhoneVerify />} />
        <Route path="profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
