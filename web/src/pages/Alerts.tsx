import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Box, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { Bell, Scissors, Zap } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { EmptyState, PageHeader, Panel } from '../components/ui';
import { API_ORIGIN } from '../lib/api';

type Alert = {
  kind: 'fast_cash_out' | 'pass_through'; accountId: string; lastSeen: string;
  quickPayments?: number; paymentsIn?: number; medianMinutes?: number | null; amount: number; senders?: number; sent?: number;
};
type Filter = 'all' | Alert['kind'];

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const describe = (a: Alert) => a.kind === 'fast_cash_out'
  ? {
      title: a.medianMinutes == null ? 'Sends money on within an hour' : `Usually sends money on within ${Math.round(a.medianMinutes)} min`,
      detail: `${a.quickPayments} of ${a.paymentsIn} payments in were passed on within an hour, ${rupees(a.amount)} in total.`,
    }
  : {
      title: `Paid out ${Math.round(((a.sent ?? 0) / (a.amount || 1)) * 100)}% of what it collected`,
      detail: `${rupees(a.amount)} in from ${a.senders} senders, ${rupees(a.sent ?? 0)} out.`,
    };

/** Same as the Android Alerts tab: pattern signals computed from the payments table. */
const Alerts: React.FC = () => {
  const navigate = useNavigate();
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    axios.get(`${API_ORIGIN}/api/dashboard/alerts`, { withCredentials: true })
      .then((res) => setAlerts(res.data)).catch(() => setFailed(true));
  }, []);

  const shown = alerts?.filter((a) => filter === 'all' || a.kind === filter);
  const accounts = new Set(alerts?.map((a) => a.accountId)).size;

  return (
    <Box>
      <PageHeader title="Alerts" titleTestId="alerts-heading"
        description={alerts ? `${accounts} accounts match a fast cash-out or pass-through pattern.` : 'Fast cash-out and pass-through patterns in the payments data.'}
        actions={
          <ToggleButtonGroup size="small" exclusive value={filter} onChange={(_, v) => v && setFilter(v)} aria-label="Alert type">
            <ToggleButton value="all" data-testid="alerts-filter-all">All</ToggleButton>
            <ToggleButton value="fast_cash_out" data-testid="alerts-filter-fast_cash_out">Fast cash-out</ToggleButton>
            <ToggleButton value="pass_through" data-testid="alerts-filter-pass_through">Pass-through</ToggleButton>
          </ToggleButtonGroup>
        } />
      {failed && <Typography data-testid="alerts-error" variant="body2" sx={{ color: tokens.seal }}>Alerts couldn't be loaded. Reload the page to try again.</Typography>}
      {shown?.length === 0 && <Panel><EmptyState testId="alerts-empty" icon={<Bell size={28} />} title="No alerts" body="No account matches this pattern in the payments data." /></Panel>}
      {shown && shown.length > 0 && (
        <Panel flush>
          {shown.map((a) => {
            const d = describe(a);
            return (
              <Box key={`${a.accountId}-${a.kind}`} component="button" type="button" data-testid={`alert-row-${a.accountId}-${a.kind}`}
                onClick={() => navigate(`/investigations/${encodeURIComponent(a.accountId)}`)}
                sx={{ display: 'flex', gap: 1.5, width: '100%', textAlign: 'left', background: 'none', border: 0, borderBottom: `1px solid ${tokens.rule}`, px: 3, py: 1.75, cursor: 'pointer', color: 'inherit', font: 'inherit' }}>
                <Box sx={{ pt: 0.5 }}>{a.kind === 'fast_cash_out' ? <Zap size={18} /> : <Scissors size={18} />}</Box>
                <Box sx={{ flex: 1 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography sx={{ ...monoText, fontSize: '0.875rem' }}>{a.accountId}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>{new Date(a.lastSeen).toLocaleString()}</Typography>
                  </Box>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{d.title}</Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>{d.detail}</Typography>
                </Box>
              </Box>
            );
          })}
        </Panel>
      )}
    </Box>
  );
};

export default Alerts;
