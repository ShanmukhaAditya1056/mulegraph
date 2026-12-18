import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login';
import Landing from './pages/Landing';
import Dashboard from './pages/Dashboard';
import AccountInvestigation from './pages/AccountInvestigation';
import Transactions from './pages/Transactions';
import NetworkGraph from './pages/NetworkGraph';
import Reports from './pages/Reports';
import TemporalTimeline from './pages/TemporalTimeline';
import AIExplanation from './pages/AIExplanation';
import Cases from './pages/Cases';
import EvidenceVerification from './pages/EvidenceVerification';
import Analytics from './pages/Analytics';
import DatasetManagement from './pages/DatasetManagement';
import Settings from './pages/Settings';
import Admin from './pages/Admin';
import CheckUpi from './pages/CheckUpi';
import Alerts from './pages/Alerts';
import Queue from './pages/Queue';
import Complaints from './pages/Complaints';
import Actions from './pages/Actions';
import Appeals from './pages/Appeals';
import CaseDetail from './pages/CaseDetail';
import Activity from './pages/Activity';
import Layout from './components/Layout';
import VerifyEmail from './pages/VerifyEmail';
import { AuthProvider } from './contexts/AuthContext';
import CustomerReports from './pages/CustomerReports';
import ProtectedRoute from './components/ProtectedRoute';
import GuestGuard from './components/GuestGuard';
import { ADMINS, ALL_ROLES, CASE_READERS, REPORT_READERS, SIMULATOR_USERS } from './lib/roles';

function App() {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          {/* Guest Routes: signed-in, verified users are sent on to /dashboard */}
          <Route element={<GuestGuard />}>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
          </Route>
          
          {/* Email Verification - Not purely guest, but handles own state */}
          <Route path="/verify-email" element={<VerifyEmail />} />
          
          {/* Protected Routes */}
          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="transactions" element={<Transactions />} />
              <Route path="networks" element={<NetworkGraph />} />
              <Route path="timeline" element={<TemporalTimeline />} />
              <Route path="explanation" element={<AIExplanation />} />
              <Route path="investigations" element={<AccountInvestigation />} />
              <Route path="investigations/:id" element={<AccountInvestigation />} />
              <Route path="reports" element={<Reports />} />
              <Route path="analytics" element={<Analytics />} />
              <Route path="check-upi" element={<CheckUpi />} />
              <Route path="alerts" element={<Alerts />} />
              <Route path="activity" element={<Activity />} />
              <Route path="settings" element={<Settings />} />

              {/* Pages only some roles may open; the others go to the dashboard */}
              <Route element={<ProtectedRoute roles={CASE_READERS} />}>
                <Route path="cases" element={<Cases />} />
                <Route path="cases/:id" element={<CaseDetail />} />
                <Route path="queue" element={<Queue />} />
                <Route path="complaints" element={<Complaints />} />
                <Route path="evidence" element={<EvidenceVerification />} />
              </Route>
              <Route element={<ProtectedRoute roles={REPORT_READERS} />}>
                <Route path="customer-reports" element={<CustomerReports />} />
              </Route>
              <Route element={<ProtectedRoute roles={ALL_ROLES} />}>
                <Route path="actions" element={<Actions />} />
                <Route path="appeals" element={<Appeals />} />
              </Route>
              <Route element={<ProtectedRoute roles={SIMULATOR_USERS} />}>
                <Route path="dataset" element={<DatasetManagement />} />
              </Route>
              <Route element={<ProtectedRoute roles={ADMINS} />}>
                <Route path="admin" element={<Admin />} />
              </Route>
            </Route>
          </Route>

          {/* Unknown addresses go to / (the landing page, or the dashboard when signed in) */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </AuthProvider>
  );
}

export default App;
