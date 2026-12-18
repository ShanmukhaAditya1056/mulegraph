import { tokens } from '../theme';
import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { hasRole, type Role } from '../lib/roles';
import AccessPending from '../pages/AccessPending';
import { Box, CircularProgress } from '@mui/material';

/** Lets in verified users with a role. With `roles`, only those roles; others go to the dashboard. */
const ProtectedRoute: React.FC<{ roles?: readonly Role[] }> = ({ roles }) => {
  const { user, isVerified, loading, profile, profileFailed, isCustomerAccount } = useAuth();

  if (loading || (user && isVerified && !profile && !profileFailed)) {
    return (
      <Box sx={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', bgcolor: tokens.paper }}>
        <CircularProgress data-testid="protected-route-loading" />
      </Box>
    );
  }

  // Condition 1: No User
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Condition 2: Unverified User
  if (user && !isVerified) {
    return <Navigate to="/verify-email" replace />;
  }

  // Condition 3: No access (a failed refresh keeps the access already loaded)
  if (isCustomerAccount) return <AccessPending state="customer" />;
  if (!profile) return <AccessPending state="failed" />;
  if (!profile.active) return <AccessPending state="disabled" />;
  if (!profile.role) return <AccessPending state="waiting" />;
  if (roles && !hasRole(profile, roles)) {
    return <Navigate to="/dashboard" replace />;
  }

  // Condition 4: Verified User with a role
  return <Outlet />;
};

export default ProtectedRoute;
