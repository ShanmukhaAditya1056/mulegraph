import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography,
} from '@mui/material';
import { tokens, monoText } from '../theme';
import { PageHeader, Panel, Tag } from '../components/ui';
import { API_ORIGIN, connectSocket } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { CASE_WORKERS, hasRole } from '../lib/roles';

type Case = {
  case_id: string; user_id: string; incident_type: string; status: string; priority: string; owner_name: string | null; owner: number | null;
  description: string | null; sla_due_at: string | null; sla_breached: boolean; disposition: string | null; org_id: number;
};
type Ev = { id: number; type: string; payload: Record<string, any>; at: string; actor_name: string | null };

// Mirrors api/src/lib/cases.ts. The API decides; this only offers the next steps.
const NEXT: Record<string, string[]> = {
  new: ['triage'], triage: ['investigating', 'closed'], investigating: ['escalated', 'closed'], escalated: ['investigating', 'closed'],
  action_pending: ['investigating'], action_taken: ['closed'], closed: ['investigating'],
};
const DISPOSITIONS = [
  ['confirmed_mule', 'Confirmed mule'], ['unwitting_mule', 'Unwitting mule'], ['victim_account', 'Victim account'],
  ['false_positive', 'False positive'], ['insufficient_evidence', 'Insufficient evidence'], ['commercial_dispute', 'Commercial dispute (not mule activity)'],
] as const;
/** Written definitions, so two investigators close like cases alike (section 15.6). */
const DEFINITIONS: Record<string, string> = {
  confirmed_mule: 'The holder knowingly moved fraud money for others.',
  unwitting_mule: 'The account moved fraud money, but the holder was tricked or lent it without understanding.',
  victim_account: 'The holder lost money, or forwarded it under a fraudster\'s instructions.',
  false_positive: 'The activity has a legitimate explanation that was checked.',
  insufficient_evidence: 'Neither mule activity nor a legitimate explanation could be shown.',
  commercial_dispute: 'A purchase or service went wrong between two parties; no mule activity.',
};
const BASES = [['ncrp_ack', 'NCRP acknowledgement'], ['police_notice', 'Police notice'], ['court_order', 'Court order'], ['complaint', 'Corroborated (L2) complaint']] as const;

const describe = (e: Ev) => {
  const p = e.payload;
  switch (e.type) {
    case 'created': return 'Case opened';
    case 'status': return `Status ${p.from} → ${p.to}${p.disposition ? ` (${String(p.disposition).replace(/_/g, ' ')})` : ''}`;
    case 'comment': return p.comment;
    case 'assign': return `Assigned to ${p.name}`;
    case 'priority': return `Priority ${p.from} → ${p.to}`;
    case 'link': return `Linked ${p.kind} ${p.ref_id}`;
    case 'action': return `Bank action #${p.id}: ${String(p.step).replace('_', ' ')}${p.type ? ` (${p.type})` : ''}`;
    case 'evidence': return `Evidence #${p.id}: ${p.step}`;
    default: return e.type;
  }
};

/** One case: its status, owner and SLA, a timeline of everything that happened, and the next steps. */
const CaseDetail: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const canWork = hasRole(useAuth().profile, CASE_WORKERS);
  const [c, setC] = useState<Case | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [closing, setClosing] = useState(false);
  const [disposition, setDisposition] = useState('confirmed_mule');
  const [asking, setAsking] = useState(false);
  const [req, setReq] = useState({ type: 'hold', account_id: '', amount: '', legal_basis_kind: 'ncrp_ack', legal_basis_ref: '' });
  const [sent, setSent] = useState<string | null>(null);

  const load = useCallback(() => {
    axios.get(`${API_ORIGIN}/api/incidents/${id}`, { withCredentials: true }).then((r) => setC(r.data)).catch(() => setMissing(true));
    axios.get(`${API_ORIGIN}/api/incidents/${id}/events`, { withCredentials: true }).then((r) => setEvents(r.data)).catch(() => undefined);
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    const socket = connectSocket();
    socket.on('case_updated', load);
    return () => { socket.disconnect(); };
  }, [load]);

  const call = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); load(); return true; } catch (e: any) { setError(e?.response?.data?.error ?? 'That did not work. Try again.'); return false; }
  };
  /** The server keeps the PDF and registers its hash as evidence; the copy saved here verifies against it. */
  const report = () => call(async () => {
    const made = await axios.post(`${API_ORIGIN}/api/reports/case/${id}`, {}, { withCredentials: true });
    const file = await axios.get(`${API_ORIGIN}${made.data.download}`, { responseType: 'blob', withCredentials: true });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file.data);
    a.download = `${id}-report.pdf`;
    a.click();
    URL.revokeObjectURL(a.href);
    setSent('PDF saved. Its hash is registered as evidence: check any copy on the Evidence page.');
  });
  const move = (status: string, extra: object = {}) => call(() => axios.patch(`${API_ORIGIN}/api/incidents/${id}`, { status, ...extra }, { withCredentials: true }));

  if (missing) return <Typography data-testid="case-missing">No such case in your organisation.</Typography>;
  if (!c) return <Typography color="text.secondary">Loading…</Typography>;

  return (
    <Box>
      <PageHeader title={<>{c.case_id} <Tag tone="thread" testId="case-status">{c.status.replace('_', ' ')}</Tag></>} titleTestId="case-heading"
        description={`${c.incident_type} · suspect ${c.user_id} · ${c.priority} priority · owner ${c.owner_name ?? 'nobody'}`}
        actions={<>
          {canWork && <Button variant="outlined" data-testid="case-pdf" onClick={report}>PDF report</Button>}
          <Button variant="outlined" data-testid="case-evidence-link" onClick={() => navigate(`/evidence?case=${c.case_id}`)}>Evidence</Button>
          <Button variant="outlined" onClick={() => navigate('/cases')}>All cases</Button>
        </>} />
      {error && <Alert severity="error" data-testid="case-error" sx={{ mb: 2 }}>{error}</Alert>}
      {sent && <Alert severity="success" onClose={() => setSent(null)} sx={{ mb: 2 }} data-testid="case-sent">{sent}</Alert>}

      <Panel title="Next steps" sx={{ mb: 3 }} bodySx={{ pt: 2 }}>
        {c.sla_due_at && c.status === 'new' && (
          <Typography variant="body2" data-testid="case-sla" sx={{ mb: 1.5, color: c.sla_breached ? tokens.seal : 'text.secondary' }}>
            First action due {new Date(c.sla_due_at).toLocaleString()}{c.sla_breached ? ' (late)' : ''}
          </Typography>
        )}
        {canWork ? (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            {(NEXT[c.status] ?? []).map((s) => (
              <Button key={s} variant={s === 'closed' ? 'outlined' : 'contained'} data-testid={`case-move-${s}`}
                onClick={() => (s === 'closed' ? setClosing(true) : move(s))}>
                {s === 'closed' ? 'Close the case…' : c.status === 'closed' ? 'Reopen' : `Move to ${s}`}
              </Button>
            ))}
            {['investigating', 'escalated', 'action_pending', 'action_taken'].includes(c.status) && (
              <Button variant="outlined" data-testid="case-ask-action" onClick={() => { setAsking(true); setReq({ ...req, account_id: c.user_id }); }}>Ask a bank to act…</Button>
            )}
          </Box>
        ) : <Typography variant="body2" color="text.secondary">Your role can read this case but not change it.</Typography>}
        {c.status === 'closed' && <Typography variant="body2" sx={{ mt: 1.5 }} data-testid="case-disposition">Closed as {String(c.disposition).replace(/_/g, ' ')}.</Typography>}
      </Panel>

      <Panel title="Timeline" bodySx={{ pt: 2 }}>
        {canWork && (
          <Box sx={{ display: 'flex', gap: 1, mb: 2 }}>
            <TextField size="small" fullWidth placeholder="Add a comment" value={comment} onChange={(e) => setComment(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'case-comment' } }} />
            <Button variant="contained" disabled={!comment.trim()} data-testid="case-comment-submit"
              onClick={async () => { if (await call(() => axios.post(`${API_ORIGIN}/api/incidents/${id}/events`, { comment }, { withCredentials: true }))) setComment(''); }}>Add</Button>
          </Box>
        )}
        {events.slice().reverse().map((e) => (
          <Box key={e.id} data-testid={`case-event-${e.id}`} sx={{ display: 'flex', gap: 2, py: 1, borderBottom: `1px solid ${tokens.rule}` }}>
            <Typography variant="caption" sx={{ ...monoText, color: 'text.secondary', minWidth: 150 }}>{new Date(e.at).toLocaleString()}</Typography>
            <Typography variant="body2" sx={{ flex: 1 }}>{describe(e)}</Typography>
            <Typography variant="caption" color="text.secondary">{e.actor_name ?? 'system'}</Typography>
          </Box>
        ))}
      </Panel>

      <Dialog open={closing} onClose={() => setClosing(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Close {c.case_id}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          <Typography variant="body2" color="text.secondary">The result is the label the model learns from. Insufficient evidence and commercial disputes teach it nothing.</Typography>
          <TextField select label="Result" value={disposition} onChange={(e) => setDisposition(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'case-disposition-select' } }}
            helperText={<span data-testid="case-disposition-definition">{DEFINITIONS[disposition]}</span>}>
            {DISPOSITIONS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
          </TextField>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setClosing(false)} sx={{ color: 'text.secondary' }}>Cancel</Button>
          <Button variant="contained" data-testid="case-close-submit" onClick={async () => { if (await move('closed', { disposition })) setClosing(false); }}>Close case</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={asking} onClose={() => setAsking(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Ask a bank to act</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          <Typography variant="body2" color="text.secondary">A different supervisor approves it, then the bank's own desk acts. A score alone is never a basis.</Typography>
          <TextField select label="Action" value={req.type} onChange={(e) => setReq({ ...req, type: e.target.value })}>
            {['hold', 'debit_freeze', 'monitor'].map((t) => <MenuItem key={t} value={t}>{t.replace('_', ' ')}</MenuItem>)}
          </TextField>
          <TextField label="Account" value={req.account_id} onChange={(e) => setReq({ ...req, account_id: e.target.value })} slotProps={{ htmlInput: { 'data-testid': 'action-account' } }} />
          {req.type === 'hold' && <TextField label="Amount to hold (₹)" type="number" value={req.amount} onChange={(e) => setReq({ ...req, amount: e.target.value })} slotProps={{ htmlInput: { 'data-testid': 'action-amount' } }} />}
          {req.type !== 'monitor' && <>
            <TextField select label="Legal basis" value={req.legal_basis_kind} onChange={(e) => setReq({ ...req, legal_basis_kind: e.target.value })}>
              {BASES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
            <TextField label={req.legal_basis_kind === 'complaint' ? 'Complaint reference' : 'Notice or acknowledgement number'} value={req.legal_basis_ref}
              onChange={(e) => setReq({ ...req, legal_basis_ref: e.target.value })} slotProps={{ htmlInput: { 'data-testid': 'action-basis-ref' } }} />
          </>}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setAsking(false)} sx={{ color: 'text.secondary' }}>Cancel</Button>
          <Button variant="contained" data-testid="action-submit" onClick={async () => {
            const ok = await call(() => axios.post(`${API_ORIGIN}/api/actions`, {
              case_id: c.case_id, account_id: req.account_id, type: req.type,
              amount: req.type === 'hold' ? Number(req.amount) : undefined,
              ...(req.type === 'monitor' ? {} : { legal_basis_kind: req.legal_basis_kind, legal_basis_ref: req.legal_basis_ref || undefined }),
            }, { withCredentials: true }));
            if (ok) { setAsking(false); setSent('Request sent. A different supervisor now has to approve it.'); }
          }}>Send request</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default CaseDetail;
