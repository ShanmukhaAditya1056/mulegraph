import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { Landmark } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { EmptyState, PageHeader, Panel, Tag } from '../components/ui';
import { API_ORIGIN, connectSocket } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { APPROVERS, BANK_DESK, hasRole } from '../lib/roles';

type Act = {
  id: number; case_id: string; account_id: string; type: string; amount: string | null; legal_basis_kind: string; legal_basis_ref: string | null;
  status: string; maker_name: string; checker_name: string | null; bank_note: string | null; review_by: string | null; review_overdue: boolean; unrelated_view?: boolean;
};

const TYPES: Record<string, string> = { hold: 'Hold', debit_freeze: 'Debit freeze', monitor: 'Monitor', release: 'Release' };
const BASIS: Record<string, string> = { ncrp_ack: 'NCRP acknowledgement', police_notice: 'Police notice', court_order: 'Court order', complaint: 'Corroborated complaint', none: '—' };
const tone = (s: string) => (s === 'accepted' || s === 'released' ? 'verdigris' : s === 'rejected' || s === 'declined' ? 'seal' : s === 'approved' ? 'ochre' : 'ink') as 'verdigris' | 'seal' | 'ochre' | 'ink';

/**
 * Bank action requests. A supervisor other than the maker approves; then the bank's own desk accepts and records
 * what it did. This is a simulation: nothing here moves money.
 */
const Actions: React.FC = () => {
  const { profile } = useAuth();
  const checker = hasRole(profile, APPROVERS);
  const desk = hasRole(profile, BANK_DESK);
  const [status, setStatus] = useState<string>(desk ? 'approved' : checker ? 'requested' : 'all');
  const [rows, setRows] = useState<Act[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{ act: Act; step: 'reject' | 'bank' } | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(() => {
    axios.get(`${API_ORIGIN}/api/actions`, { params: { status: status === 'all' ? undefined : status }, withCredentials: true })
      .then((r) => { setRows(r.data.actions); setFailed(false); }).catch(() => setFailed(true));
  }, [status]);
  useEffect(load, [load]);
  useEffect(() => {
    const socket = connectSocket();
    socket.on('action_pending', load);
    return () => { socket.disconnect(); };
  }, [load]);

  const post = async (id: number, step: string, body: object = {}) => {
    setError(null);
    try {
      await axios.post(`${API_ORIGIN}/api/actions/${id}/${step}`, body, { withCredentials: true });
      setDeciding(null); setNote('');
      load();
    } catch (e: any) {
      setError(e?.response?.data?.error ?? 'That did not work. Try again.');
    }
  };

  return (
    <Box>
      <PageHeader title="Bank actions" titleTestId="actions-heading"
        description="Requests to hold, freeze or release money. One person asks, a different supervisor approves, then the bank's own desk acts. Simulated: no real money moves."
        actions={
          <ToggleButtonGroup size="small" exclusive value={status} onChange={(_, v) => v && setStatus(v)} aria-label="Status">
            {(desk ? ['approved', 'accepted', 'declined'] : ['requested', 'approved', 'accepted', 'all']).map((s) => (
              <ToggleButton key={s} value={s} data-testid={`actions-filter-${s}`}>{s === 'requested' ? 'Needs approval' : s === 'approved' ? 'Waiting for bank' : s}</ToggleButton>
            ))}
          </ToggleButtonGroup>
        } />
      {failed && <Typography data-testid="actions-error" variant="body2" sx={{ color: tokens.seal, mb: 2 }}>Requests couldn't be loaded.</Typography>}
      {error && <Alert severity="error" data-testid="actions-action-error" sx={{ mb: 2 }}>{error}</Alert>}
      {rows?.length === 0 && <Panel><EmptyState testId="actions-empty" icon={<Landmark size={28} />} title="Nothing here" body="No request matches this view." /></Panel>}
      {rows && rows.length > 0 && (
        <Panel flush>
          {rows.map((a) => (
            <Box key={a.id} data-testid={`action-row-${a.id}`} sx={{ display: 'flex', gap: 2, px: 3, py: 2, borderBottom: `1px solid ${tokens.rule}`, flexWrap: 'wrap', alignItems: 'center' }}>
              <Box sx={{ flex: 1, minWidth: 260 }}>
                <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Tag tone={tone(a.status)} testId={`action-status-${a.id}`}>{a.status}</Tag>
                  <Typography sx={{ fontWeight: 600 }}>{TYPES[a.type]}{a.amount ? ` ₹${Math.round(Number(a.amount)).toLocaleString('en-IN')}` : ''}</Typography>
                  <Typography sx={{ ...monoText, fontSize: '0.8125rem' }}>{a.account_id}</Typography>
                  <Tag tone="thread">{a.case_id}</Tag>
                  {a.review_overdue && <Tag tone="seal">review overdue</Tag>}
                  {a.unrelated_view && <Tag tone="ochre" testId={`action-flag-${a.id}`}>viewed by unconnected staff beforehand</Tag>}
                </Box>
                <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
                  Asked by {a.maker_name}{a.checker_name ? `, approved by ${a.checker_name}` : ''} · basis: {BASIS[a.legal_basis_kind]}{a.legal_basis_ref ? ` ${a.legal_basis_ref}` : ''}
                  {a.review_by ? ` · review by ${new Date(a.review_by).toLocaleDateString()}` : ''}
                </Typography>
                {a.bank_note && <Typography variant="body2" sx={{ mt: 0.5 }}>Bank: {a.bank_note}</Typography>}
              </Box>
              <Box sx={{ display: 'flex', gap: 1 }}>
                {checker && a.status === 'requested' && <>
                  <Button size="small" variant="contained" data-testid={`action-approve-${a.id}`} onClick={() => post(a.id, 'approve')}>Approve</Button>
                  <Button size="small" variant="outlined" data-testid={`action-reject-${a.id}`} onClick={() => { setDeciding({ act: a, step: 'reject' }); setNote(''); }}>Reject</Button>
                </>}
                {desk && a.status === 'approved' && <>
                  <Button size="small" variant="contained" data-testid={`action-accept-${a.id}`} onClick={() => { setDeciding({ act: a, step: 'bank' }); setNote(''); }}>Record what the bank did</Button>
                  <Button size="small" variant="outlined" data-testid={`action-decline-${a.id}`} onClick={() => post(a.id, 'bank-decision', { decision: 'rejected', note: 'Declined by the bank' })}>Decline</Button>
                </>}
              </Box>
            </Box>
          ))}
        </Panel>
      )}

      <Dialog open={!!deciding} onClose={() => setDeciding(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{deciding?.step === 'reject' ? 'Reject this request' : 'Record the bank\'s action'}</DialogTitle>
        <DialogContent sx={{ mt: 1 }}>
          <TextField fullWidth multiline rows={2} label={deciding?.step === 'reject' ? 'Why (required)' : 'What was done (for example the amount held)'} value={note}
            onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'actions-note' } }} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setDeciding(null)} sx={{ color: 'text.secondary' }}>Cancel</Button>
          <Button variant="contained" data-testid="actions-note-submit" disabled={deciding?.step === 'reject' && note.trim().length < 3}
            onClick={() => deciding && (deciding.step === 'reject' ? post(deciding.act.id, 'reject', { note }) : post(deciding.act.id, 'bank-decision', { decision: 'accepted', note: note || undefined }))}>
            {deciding?.step === 'reject' ? 'Reject' : 'Save'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default Actions;
