import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Box, Typography } from '@mui/material';
import { tokens } from '../theme';
import { PageHeader, Panel } from '../components/ui';
import { API_ORIGIN } from '../lib/api';
import { ROLE_NAMES, type Profile } from '../lib/roles';

type SignIn = { at: string; client: string | null; device: string | null };
type Summary = {
  casesByStatus: { status: string; n: number }[];
  recentAccounts: { accountId: string; tier: string | null; score: number | null }[];
  reportsShared: number;
};

const Row: React.FC<{ label: string; testId?: string; children: React.ReactNode }> = ({ label, testId, children }) => (
  <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 3, py: 1.5, borderBottom: `1px solid ${tokens.rule}`, '&:last-of-type': { borderBottom: 'none' } }}>
    <Typography variant="body2" sx={{ color: 'text.secondary' }}>{label}</Typography>
    <Typography data-testid={testId} variant="body2" sx={{ fontWeight: 600, textAlign: 'right' }}>{children}</Typography>
  </Box>
);

const Settings: React.FC = () => {
  const [me, setMe] = useState<Profile | null>(null);
  const [signIns, setSignIns] = useState<SignIn[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const get = (path: string) => axios.get(`${API_ORIGIN}/api/me${path}`, { withCredentials: true });
    get('').then((res) => setMe(res.data)).catch(() => setFailed(true));
    get('/summary').then((res) => { setSignIns(res.data.signIns); setSummary(res.data); }).catch(() => setFailed(true));
  }, []);

  return (
    <Box sx={{ maxWidth: 820 }}>
      <PageHeader title="Settings" titleTestId="settings-heading" description="Your MuleGraph account. The same sign-in works on web and Android." />

      {failed && (
        <Typography data-testid="settings-error" variant="body2" sx={{ color: tokens.seal, mb: 2 }}>
          Some of your account details couldn't be loaded. Reload the page to try again.
        </Typography>
      )}

      <Panel title="Profile" sx={{ mb: 2.5 }}>
        <Row label="Name" testId="settings-name">{me?.name ?? '—'}</Row>
        <Row label="Email" testId="settings-email">{me?.email ?? '—'}</Row>
        <Row label="Role" testId="settings-role">{me?.role ? ROLE_NAMES[me.role] : '—'}</Row>
        <Row label="Organisation" testId="settings-org">{me?.orgName ?? '—'}</Row>
        <Row label="Member since">{me ? new Date(me.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</Row>
      </Panel>

      <Panel title="Your work" description="Counted by the server, so web and phone agree." sx={{ mb: 2.5 }}>
        {summary?.casesByStatus.length === 0 && <Row label="Cases you opened">None yet</Row>}
        {summary?.casesByStatus.map((c) => <Row key={c.status} label={`Cases: ${c.status}`}>{c.n}</Row>)}
        <Row label="Reports shared" testId="settings-reports-shared">{summary?.reportsShared ?? '—'}</Row>
        {summary?.recentAccounts.map((a) => <Row key={a.accountId} label={`Recently viewed`}>{a.accountId}{a.tier ? ` (${a.tier})` : ''}</Row>)}
      </Panel>

      <Panel title="Recent sign-ins" description="If you don't recognise one, change your password.">
        {signIns?.length === 0 && <Typography variant="body2" sx={{ color: 'text.secondary' }}>No sign-ins recorded yet.</Typography>}
        {signIns?.map((s) => <Row key={s.at} label={new Date(s.at).toLocaleString()}>{s.device || s.client || 'Unknown device'}</Row>)}
      </Panel>
    </Box>
  );
};

export default Settings;
