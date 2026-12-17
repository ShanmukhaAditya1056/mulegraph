import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { Bell } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { EmptyState, PageHeader, Panel, RiskChip, Tag } from '../components/ui';
import { API_ORIGIN, connectSocket } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { APPROVERS, CASE_WORKERS, hasRole } from '../lib/roles';

type QueueAlert = {
  id: number; account_id: string; tier: 'High' | 'Medium'; score: string; amount_at_risk: string; priority: string; status: string;
  assignee_name: string | null; last_seen: string; hit_count: number; reasons: string[]; sla_due_at: string | null; sla_breached: boolean; case_id: string | null;
};

const REASONS = [
  ['legitimate_activity', 'Legitimate activity'], ['merchant', 'Merchant or shop'], ['legit_collection', 'Group collection'],
  ['duplicate', 'Duplicate'], ['other', 'Other'],
] as const;

const rupees = (n: string | number) => `₹${Math.round(Number(n)).toLocaleString('en-IN')}`;
const left = (iso: string | null) => {
  if (!iso) return '';
  const m = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  return m < 0 ? `${-m} min late` : m < 120 ? `${m} min left` : `${Math.round(m / 60)} h left`;
};

/** The live alert queue: one alert per account, highest priority first. Triage here, then open a case. */
const Queue: React.FC = () => {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const canWork = hasRole(profile, CASE_WORKERS);
  const supervisor = hasRole(profile, APPROVERS);
  const [load_, setLoad] = useState<{ people: { id: number; name: string; alerts_held: number; alerts_late: number; cases_open: number; cases_late: number }[]; unassigned_alerts: number } | null>(null);
  const [alerts, setAlerts] = useState<QueueAlert[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [mine, setMine] = useState<'all' | 'mine'>('all');
  const [tier, setTier] = useState<'all' | 'High' | 'Medium'>('all');
  const [dismissing, setDismissing] = useState<QueueAlert | null>(null);
  const [snoozing, setSnoozing] = useState<QueueAlert | null>(null);
  const [code, setCode] = useState('legitimate_activity');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    axios.get(`${API_ORIGIN}/api/alerts`, { params: { mine: mine === 'mine' ? 'true' : undefined, tier: tier === 'all' ? undefined : tier, limit: 100 }, withCredentials: true })
      .then((r) => { setAlerts(r.data.alerts); setFailed(false); }).catch(() => setFailed(true));
  }, [mine, tier]);

  useEffect(load, [load]);
  useEffect(() => {
    if (supervisor) axios.get(`${API_ORIGIN}/api/alerts/workload`, { withCredentials: true }).then((r) => setLoad(r.data)).catch(() => undefined);
  }, [supervisor, alerts]);
  useEffect(() => {
    const socket = connectSocket();
    socket.on('alert_created', load);
    socket.on('alert_updated', load);
    return () => { socket.disconnect(); };
  }, [load]);

  const act = async (id: number, action: string, body: object = {}) => {
    setError(null);
    try {
      const res = await axios.post(`${API_ORIGIN}/api/alerts/${id}/${action}`, body, { withCredentials: true });
      setDismissing(null); setSnoozing(null); setText('');
      load();
      return res.data;
    } catch (e: any) {
      setError(e?.response?.data?.error ?? 'That did not work. Try again.');
    }
  };
  const openCase = async (a: QueueAlert) => {
    const made = await act(a.id, 'case');
    if (made) navigate('/cases');
  };

  return (
    <Box>
      <PageHeader title="Alert queue" titleTestId="queue-heading"
        description="One alert per account, highest priority first. A payment that scores High or Medium raises or updates the account's alert within seconds."
        actions={<>
          <ToggleButtonGroup size="small" exclusive value={mine} onChange={(_, v) => v && setMine(v)} aria-label="Whose alerts">
            <ToggleButton value="all" data-testid="queue-scope-all">All</ToggleButton>
            <ToggleButton value="mine" data-testid="queue-scope-mine">Assigned to me</ToggleButton>
          </ToggleButtonGroup>
          <ToggleButtonGroup size="small" exclusive value={tier} onChange={(_, v) => v && setTier(v)} aria-label="Tier">
            <ToggleButton value="all" data-testid="queue-tier-all">Any tier</ToggleButton>
            <ToggleButton value="High" data-testid="queue-tier-high">High</ToggleButton>
            <ToggleButton value="Medium" data-testid="queue-tier-medium">Medium</ToggleButton>
          </ToggleButtonGroup>
        </>} />
      {failed && <Typography data-testid="queue-error" variant="body2" sx={{ color: tokens.seal, mb: 2 }}>The queue couldn't be loaded. Reload the page to try again.</Typography>}
      {error && <Typography data-testid="queue-action-error" variant="body2" sx={{ color: tokens.seal, mb: 2 }}>{error}</Typography>}
      {load_ && (
        <Panel title="Who holds what" description={`${load_.unassigned_alerts} alerts nobody has taken.`} sx={{ mb: 2.5 }} bodySx={{ pt: 1.5 }}>
          {load_.people.map((p) => (
            <Box key={p.id} data-testid={`workload-${p.id}`} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5 }}>
              <Typography variant="body2">{p.name}</Typography>
              <Typography variant="body2" sx={{ color: p.alerts_late + p.cases_late > 0 ? tokens.seal : 'text.secondary' }}>
                {p.alerts_held} alerts ({p.alerts_late} late) · {p.cases_open} cases ({p.cases_late} late)
              </Typography>
            </Box>
          ))}
        </Panel>
      )}
      {alerts?.length === 0 && <Panel><EmptyState testId="queue-empty" icon={<Bell size={28} />} title="The queue is empty" body="No account has a live alert." /></Panel>}
      {alerts && alerts.length > 0 && (
        <Panel flush>
          {alerts.map((a) => (
            <Box key={a.id} data-testid={`queue-row-${a.id}`} sx={{ display: 'flex', gap: 2, px: 3, py: 2, borderBottom: `1px solid ${tokens.rule}`, flexWrap: 'wrap' }}>
              <Box sx={{ flex: 1, minWidth: 260 }}>
                <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
                  <RiskChip level={a.tier} />
                  <Typography component="button" onClick={() => navigate(`/investigations/${encodeURIComponent(a.account_id)}`)}
                    sx={{ ...monoText, fontSize: '0.875rem', background: 'none', border: 0, p: 0, cursor: 'pointer', color: 'inherit', textDecoration: 'underline' }}>{a.account_id}</Typography>
                  <Tag tone={a.status === 'escalated' ? 'seal' : a.status === 'assigned' ? 'verdigris' : 'ink'}>{a.status}</Tag>
                  {a.case_id && <Tag tone="thread">{a.case_id}</Tag>}
                  {a.sla_due_at && <Tag tone={a.sla_breached ? 'seal' : 'ochre'} testId={`queue-sla-${a.id}`}>{left(a.sla_due_at)}</Tag>}
                </Box>
                <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.75 }}>
                  {rupees(a.amount_at_risk)} in this week · score {Math.round(Number(a.score))} · {a.hit_count} {a.hit_count === 1 ? 'hit' : 'hits'}
                  {a.assignee_name ? ` · ${a.assignee_name}` : ''}
                </Typography>
                <Typography variant="body2" sx={{ mt: 0.5 }}>{a.reasons.join(' · ')}</Typography>
              </Box>
              {canWork && (
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                  {!a.case_id && <Button size="small" variant="contained" data-testid={`queue-case-${a.id}`} onClick={() => openCase(a)}>Open case</Button>}
                  <Button size="small" variant="outlined" data-testid={`queue-assign-${a.id}`} onClick={() => act(a.id, 'assign')}>Take</Button>
                  <Button size="small" variant="outlined" data-testid={`queue-escalate-${a.id}`} disabled={a.status === 'escalated'} onClick={() => act(a.id, 'escalate')}>Escalate</Button>
                  <Button size="small" variant="outlined" data-testid={`queue-snooze-${a.id}`} onClick={() => { setSnoozing(a); setText(''); }}>Snooze</Button>
                  <Button size="small" variant="outlined" data-testid={`queue-dismiss-${a.id}`} onClick={() => { setDismissing(a); setText(''); }}>Dismiss</Button>
                </Box>
              )}
            </Box>
          ))}
        </Panel>
      )}

      <Dialog open={!!dismissing} onClose={() => setDismissing(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Dismiss alert on {dismissing?.account_id}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          <Typography variant="body2" color="text.secondary">The reason is kept. "Legitimate", "merchant" and "group collection" also teach the model that this account is fine.</Typography>
          <TextField select label="Reason" value={code} onChange={(e) => setCode(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'queue-dismiss-reason' } }}>
            {REASONS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
          </TextField>
          <TextField label="Note (optional)" value={text} onChange={(e) => setText(e.target.value)} multiline rows={2} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setDismissing(null)} sx={{ color: 'text.secondary' }}>Cancel</Button>
          <Button variant="contained" data-testid="queue-dismiss-submit" onClick={() => dismissing && act(dismissing.id, 'dismiss', { reason_code: code, note: text || undefined })}>Dismiss</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!snoozing} onClose={() => setSnoozing(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Snooze alert on {snoozing?.account_id}</DialogTitle>
        <DialogContent sx={{ mt: 1 }}>
          <TextField label="Why (at least 3 characters)" fullWidth value={text} onChange={(e) => setText(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'queue-snooze-reason' } }} />
          <Typography variant="caption" color="text.secondary">It comes back to the queue in 4 hours.</Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setSnoozing(null)} sx={{ color: 'text.secondary' }}>Cancel</Button>
          <Button variant="contained" disabled={text.trim().length < 3} data-testid="queue-snooze-submit" onClick={() => snoozing && act(snoozing.id, 'snooze', { hours: 4, reason: text })}>Snooze</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default Queue;
