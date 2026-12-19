import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Box, Button, Typography } from '@mui/material';
import { History } from 'lucide-react';
import { tokens } from '../theme';
import { EmptyState, PageHeader, Panel } from '../components/ui';
import { API_ORIGIN } from '../lib/api';
import AccessReport from '../components/AccessReport';
import { useAuth } from '../contexts/AuthContext';
import { hasRole } from '../lib/roles';

type Entry = { action: string; target: string | null; client: string | null; at: string };
const PAGE = 30;

const text = (e: Entry) => {
  switch (e.action) {
    case 'view_account': return `Viewed account ${e.target}`;
    case 'search': return `Searched accounts for "${e.target}"`;
    case 'check_upi': return `Checked UPI ID ${e.target}`;
    case 'search_payments': return `Searched payments for "${e.target}"`;
    case 'open_case': return `Opened case ${e.target}`;
    case 'view_case': return `Viewed case ${e.target}`;
    case 'share_report': return `Shared the report on ${e.target}`;
    case 'sign_in': return 'Signed in';
    case 'promote_model': return `Made ${e.target} the live model`;
    default: return e.action;
  }
};
const link = (e: Entry) => !e.target ? null
  : e.action === 'view_account' || e.action === 'share_report' ? `/investigations/${encodeURIComponent(e.target)}`
  : e.action === 'open_case' || e.action === 'view_case' ? '/cases' : null;

/** Same as the Android "Your activity" screen. The server records it; nobody can edit or delete an entry. */
const Activity: React.FC = () => {
  const navigate = useNavigate();
  const reviewer = hasRole(useAuth().profile, ['supervisor', 'auditor', 'admin']);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (offset: number) => {
    try {
      const res = await axios.get(`${API_ORIGIN}/api/me/activity`, { params: { limit: PAGE, offset }, withCredentials: true });
      setEntries((prev) => (offset ? [...prev, ...res.data.entries] : res.data.entries));
      setTotal(res.data.total);
    } catch { setFailed(true); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(0); }, [load]);

  return (
    <Box sx={{ maxWidth: 820 }}>
      <PageHeader title="Your activity" titleTestId="activity-heading" description={loading ? undefined : `${total.toLocaleString()} entries, kept by the server`} />
      {reviewer && <AccessReport />}
      {failed && <Typography data-testid="activity-error" variant="body2" sx={{ color: tokens.seal }}>Your activity couldn't be loaded. Reload the page to try again.</Typography>}
      {!loading && !failed && entries.length === 0 && <Panel><EmptyState testId="activity-empty" icon={<History size={28} />} title="Nothing yet" body="Accounts you open, searches and cases show up here." /></Panel>}
      {entries.length > 0 && (
        <Panel flush>
          {entries.map((e, i) => {
            const to = link(e);
            return (
              <Box key={`${e.at}-${i}`} component={to ? 'button' : 'div'} {...(to ? { type: 'button', onClick: () => navigate(to) } : {})} data-testid={`activity-row-${i}`}
                sx={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 0, borderBottom: `1px solid ${tokens.rule}`, px: 3, py: 1.5, cursor: to ? 'pointer' : 'default', color: 'inherit', font: 'inherit' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{text(e)}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {new Date(e.at).toLocaleString()}{e.client === 'android' ? ', Phone' : e.client === 'web' ? ', Web' : ''}
                </Typography>
              </Box>
            );
          })}
        </Panel>
      )}
      {entries.length < total && <Button data-testid="activity-show-older" sx={{ mt: 2 }} variant="outlined" onClick={() => void load(entries.length)}>Show older</Button>}
    </Box>
  );
};

export default Activity;
