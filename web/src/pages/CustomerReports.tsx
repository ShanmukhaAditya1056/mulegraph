import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { UserRoundSearch } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { EmptyState, PageHeader, Panel, Tag } from '../components/ui';
import { API_ORIGIN } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { REPORT_REVIEWERS, hasRole } from '../lib/roles';

type Row = {
  ref: string; bank: string; claim: { utr: string; amount: number; paid_at: string; sender: string; receiver: string };
  match_status: 'matched' | 'partial' | 'unmatched' | 'not_checked'; review_status: 'submitted' | 'verified' | 'rejected'; trust_level: string;
  scam_type: string; ncrp_ack_no: string | null; description: string | null; reported_at: string; review_note: string | null;
  customer_name: string; customer_phone: string | null; files: number; awaiting_reply: boolean | null;
};
type Detail = Row & { evidence: { id: number; file_name: string; mime: string; size: number; sha256: string }[]; scanned: boolean };

const MATCH: Record<string, { label: string; tone: 'verdigris' | 'ochre' | 'seal' | 'ink' }> = {
  matched: { label: 'Matches our records', tone: 'verdigris' }, partial: { label: 'Partly matches', tone: 'ochre' },
  unmatched: { label: 'Not in our data', tone: 'seal' }, not_checked: { label: 'Not checked', tone: 'ink' },
};
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/**
 * Scam reports filed by customers. A report is only a tip until someone at the bank checks it against the bank's own
 * records and verifies it; only then can it raise an alert. The match badge is a hint, never a decision.
 */
const CustomerReports: React.FC = () => {
  const { profile } = useAuth();
  const reviewer = hasRole(profile, REPORT_REVIEWERS);
  const [status, setStatus] = useState('submitted');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [messages, setMessages] = useState<{ id: number; fromBank: boolean; staffName: string | null; body: string; at: string }[]>([]);
  const [reply, setReply] = useState('');

  const load = useCallback(() => {
    axios.get(`${API_ORIGIN}/api/customer-reports`, { params: { status }, withCredentials: true })
      .then((r) => { setRows(r.data.reports); setFailed(false); }).catch(() => setFailed(true));
  }, [status]);
  useEffect(load, [load]);

  const show = async (ref: string) => {
    setError(null);
    setMessages([]); setReply('');
    try { setOpen((await axios.get(`${API_ORIGIN}/api/customer-reports/${ref}`, { withCredentials: true })).data); await loadMessages(ref); }
    catch { setError('That report could not be opened.'); }
  };
  const loadMessages = async (ref: string) =>
    setMessages((await axios.get(`${API_ORIGIN}/api/customer-reports/${ref}/messages`, { withCredentials: true })).data.messages ?? []);
  const send = async () => {
    if (!open) return;
    setError(null);
    try {
      await axios.post(`${API_ORIGIN}/api/customer-reports/${open.ref}/messages`, { body: reply.trim() }, { withCredentials: true });
      setReply(''); await loadMessages(open.ref); load();
    } catch (e: any) { setError(e?.response?.data?.error ?? 'The message could not be sent.'); }
  };
  const review = async (decision: 'verify' | 'reject') => {
    if (!open) return;
    setError(null);
    try {
      await axios.post(`${API_ORIGIN}/api/customer-reports/${open.ref}/review`, { decision, note: note || undefined }, { withCredentials: true });
      setOpen(null); setRejecting(false); setNote(''); load();
    } catch (e: any) {
      setError(e?.response?.data?.error ?? 'That did not work. Try again.');
    }
  };
  const download = async (ref: string, f: Detail['evidence'][number]) => {
    try {
      const r = await axios.get(`${API_ORIGIN}/api/customer-reports/${ref}/evidence/${f.id}`, { responseType: 'blob', withCredentials: true });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a'); a.href = url; a.download = f.file_name; a.click();
      URL.revokeObjectURL(url);
    } catch { setError('The file could not be downloaded.'); }
  };

  return (
    <Box>
      <PageHeader title="Customer reports" titleTestId="customer-reports-heading"
        description="Scam reports customers filed with your bank. Check each one against your own records, then verify or reject it. Nothing is frozen and no alert is raised until you verify."
        actions={
          <ToggleButtonGroup size="small" exclusive value={status} onChange={(_, v) => v && setStatus(v)} aria-label="Status">
            {['submitted', 'verified', 'rejected'].map((s) => (
              <ToggleButton key={s} value={s} data-testid={`cr-filter-${s}`}>{s === 'submitted' ? 'Waiting' : s}</ToggleButton>
            ))}
          </ToggleButtonGroup>
        } />
      {failed && <Typography data-testid="cr-error" variant="body2" sx={{ color: tokens.seal, mb: 2 }}>Reports couldn't be loaded.</Typography>}
      {error && !open && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {rows?.length === 0 && <Panel><EmptyState testId="cr-empty" icon={<UserRoundSearch size={28} />} title="Nothing here" body="No customer report matches this view." /></Panel>}
      {rows && rows.length > 0 && (
        <Panel flush>
          {rows.map((r) => (
            <Box key={r.ref} data-testid={`cr-row-${r.ref}`} sx={{ display: 'flex', gap: 2, px: 3, py: 2, borderBottom: `1px solid ${tokens.rule}`, flexWrap: 'wrap', alignItems: 'center' }}>
              <Box sx={{ flex: 1, minWidth: 260 }}>
                <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Tag tone={MATCH[r.match_status].tone} testId={`cr-match-${r.ref}`}>{MATCH[r.match_status].label}</Tag>
                  <Typography sx={{ fontWeight: 600 }}>{rupees(r.claim.amount)}</Typography>
                  <Typography sx={{ ...monoText, fontSize: '0.8125rem' }}>{r.claim.utr}</Typography>
                </Box>
                <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
                  {r.customer_name} · {new Date(r.reported_at).toLocaleString()} · {r.files} file{r.files === 1 ? '' : 's'}{r.awaiting_reply ? ' · customer is waiting for a reply' : ''}
                </Typography>
              </Box>
              <Button size="small" variant="outlined" data-testid={`cr-open-${r.ref}`} onClick={() => show(r.ref)}>Open</Button>
            </Box>
          ))}
        </Panel>
      )}

      <Dialog open={!!open} onClose={() => { setOpen(null); setRejecting(false); }} maxWidth="sm" fullWidth>
        <DialogTitle>Report {open?.ref}</DialogTitle>
        <DialogContent sx={{ mt: 1 }} data-testid="cr-detail">
          {open && <>
            {error && <Alert severity="error" sx={{ mb: 2 }} data-testid="cr-action-error">{error}</Alert>}
            <Tag tone={MATCH[open.match_status].tone}>{MATCH[open.match_status].label}</Tag>
            <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: 0.75, columnGap: 2, mt: 2, '& dt': { color: 'text.secondary' }, '& dd': { m: 0, wordBreak: 'break-word' } }}>
              <dt>Customer</dt><dd>{open.customer_name}{open.customer_phone ? ` · ${open.customer_phone}` : ''}</dd>
              <dt>UTR</dt><dd style={monoText as React.CSSProperties}>{open.claim.utr}</dd>
              <dt>Amount</dt><dd>{rupees(open.claim.amount)}</dd>
              <dt>Paid at</dt><dd>{new Date(open.claim.paid_at).toLocaleString()}</dd>
              <dt>From</dt><dd>{open.claim.sender}</dd>
              <dt>To (scammer)</dt><dd>{open.claim.receiver}</dd>
              <dt>Scam type</dt><dd>{open.scam_type.replace('_', ' ')}</dd>
              {open.ncrp_ack_no && <><dt>NCRP number</dt><dd>{open.ncrp_ack_no}</dd></>}
              {open.description && <><dt>What happened</dt><dd>{open.description}</dd></>}
              {open.review_note && <><dt>Review note</dt><dd>{open.review_note}</dd></>}
            </Box>
            <Typography variant="subtitle2" sx={{ mt: 2 }}>Screenshots and files {!open.scanned && '(not scanned for viruses)'}</Typography>
            {open.evidence.length === 0 && <Typography variant="body2" color="text.secondary">None attached.</Typography>}
            {open.evidence.map((f) => (
              <Box key={f.id} sx={{ display: 'flex', gap: 1, alignItems: 'center', mt: 0.5 }}>
                <Button size="small" data-testid={`cr-file-${f.id}`} onClick={() => download(open.ref, f)}>{f.file_name}</Button>
                <Typography variant="caption" sx={{ ...monoText }}>{Math.ceil(f.size / 1024)} KB · {f.sha256.slice(0, 12)}…</Typography>
              </Box>
            ))}
            <Typography variant="subtitle2" sx={{ mt: 2 }}>Messages with the customer</Typography>
            {messages.length === 0 && <Typography variant="body2" color="text.secondary">None.</Typography>}
            {messages.map((m) => (
              <Typography key={m.id} variant="body2" sx={{ mt: 0.5 }}><strong>{m.fromBank ? m.staffName : open.customer_name}</strong> · {new Date(m.at).toLocaleString()}<br />{m.body}</Typography>
            ))}
            {reviewer && (
              <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
                <TextField size="small" fullWidth label="Reply" value={reply} onChange={(e) => setReply(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'cr-reply', maxLength: 2000 } }} />
                <Button variant="outlined" data-testid="cr-reply-send" disabled={!reply.trim()} onClick={send}>Send</Button>
              </Box>
            )}
            {rejecting && <TextField fullWidth multiline rows={2} sx={{ mt: 2 }} label="Why (required)" value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'cr-note' } }} />}
          </>}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => { setOpen(null); setRejecting(false); }} sx={{ color: 'text.secondary' }}>Close</Button>
          {reviewer && open?.review_status === 'submitted' && !rejecting && <>
            <Button variant="outlined" data-testid="cr-reject" onClick={() => setRejecting(true)}>Reject</Button>
            <Button variant="contained" data-testid="cr-verify" onClick={() => review('verify')}>Verify</Button>
          </>}
          {rejecting && <Button variant="contained" data-testid="cr-reject-submit" disabled={note.trim().length < 5} onClick={() => review('reject')}>Reject report</Button>}
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default CustomerReports;
