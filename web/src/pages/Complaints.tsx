import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { Plus } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { EmptyState, PageHeader, Panel, Tag } from '../components/ui';
import { API_ORIGIN } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { CASE_WORKERS, hasRole } from '../lib/roles';

type Complaint = {
  ref: string; victim_account: string; payee_account: string | null; amount: string; scam_type: string; channel: string; trust_level: 'L0' | 'L1' | 'L2';
  trust_note: string; is_late: boolean; reported_at: string; case_id: string | null; transactions?: { txn_id: string; verified: boolean }[];
};
type Hop = { account_id: string; hop: number; received: number; forwarded: number; remaining: number; first_received_at: string; paid_to: { account_id: string; amount: number }[] };

const SCAMS = [['task_scam', 'Task scam'], ['investment', 'Investment'], ['customer_care', 'Fake customer care'], ['loan_app', 'Loan app'], ['purchase_dispute', 'Purchase dispute'], ['other', 'Other']] as const;
const CHANNELS = [['app', 'Bank app'], ['1930', '1930 helpline'], ['NCRP', 'NCRP portal'], ['branch', 'Branch']] as const;
const tone = (t: string) => (t === 'L2' ? 'verdigris' : t === 'L1' ? 'ochre' : 'ink') as 'verdigris' | 'ochre' | 'ink';
const rupees = (n: string | number) => `₹${Math.round(Number(n)).toLocaleString('en-IN')}`;
const LEVELS: Record<string, string> = { L0: 'Unverified tip', L1: 'Verified', L2: 'Corroborated' };

/** Victim complaints. The reporter must be the payer: a payment that is not theirs stays a tip and raises nothing. */
const Complaints: React.FC = () => {
  const canWork = hasRole(useAuth().profile, CASE_WORKERS);
  const [rows, setRows] = useState<Complaint[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ victim_account: '', txn_ids: '', scam_type: 'task_scam', channel: 'app', ncrp_ack_no: '', description: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [trace, setTrace] = useState<{ ref: string; hops: Hop[] } | null>(null);
  const [traceError, setTraceError] = useState<string | null>(null);

  const load = useCallback(() => {
    axios.get(`${API_ORIGIN}/api/complaints`, { params: { limit: 100 }, withCredentials: true })
      .then((r) => { setRows(r.data.complaints); setFailed(false); }).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const submit = async () => {
    setFormError(null);
    try {
      const res = await axios.post(`${API_ORIGIN}/api/complaints`, {
        ...form,
        txn_ids: form.txn_ids.split(/[\s,]+/).filter(Boolean),
        ncrp_ack_no: form.ncrp_ack_no.trim() || undefined,
        description: form.description.trim() || undefined,
      }, { withCredentials: true });
      setOpen(false);
      setNotice(res.status === 200
        ? `Already reported as ${res.data.duplicate_of}. Nothing was counted twice.`
        : `Saved as ${res.data.ref}: ${LEVELS[res.data.trust_level]}. ${res.data.trust_note}`);
      load();
    } catch (e: any) {
      setFormError(e?.response?.data?.error ?? 'Check the details and try again.');
    }
  };

  const follow = async (ref: string) => {
    setTraceError(null);
    setTrace({ ref, hops: [] });
    try {
      const res = await axios.get(`${API_ORIGIN}/api/complaints/${ref}/trace`, { params: { hops: 4 }, withCredentials: true });
      setTrace({ ref, hops: res.data.hops });
    } catch (e: any) {
      setTraceError(e?.response?.data?.error ?? "The trace couldn't be loaded.");
    }
  };

  return (
    <Box>
      <PageHeader title="Complaints" titleTestId="complaints-heading"
        description="A complaint is a signal for a person to weigh, not proof. It never freezes an account on its own; a hold needs a corroborated (L2) complaint or an official notice."
        actions={canWork && <Button data-testid="complaints-new" variant="contained" startIcon={<Plus size={18} />} onClick={() => setOpen(true)}>File a complaint</Button>} />
      {notice && <Alert data-testid="complaints-notice" severity="info" onClose={() => setNotice(null)} sx={{ mb: 2 }}>{notice}</Alert>}
      {failed && <Typography data-testid="complaints-error" variant="body2" sx={{ color: tokens.seal, mb: 2 }}>Complaints couldn't be loaded.</Typography>}
      {rows?.length === 0 && <Panel><EmptyState testId="complaints-empty" title="No complaints" body="Nobody has reported a payment yet." /></Panel>}
      {rows && rows.length > 0 && (
        <Panel flush>
          <Table data-testid="complaints-table">
            <TableHead><TableRow>
              <TableCell sx={{ pl: 3 }}>Reference</TableCell><TableCell>Victim account</TableCell><TableCell>Payee</TableCell>
              <TableCell align="right">Verified amount</TableCell><TableCell>Level</TableCell><TableCell>Why</TableCell><TableCell align="right" sx={{ pr: 3 }}> </TableCell>
            </TableRow></TableHead>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.ref} data-testid={`complaint-row-${c.ref}`}>
                  <TableCell sx={{ ...monoText, pl: 3, fontSize: '0.8125rem' }}>{c.ref}</TableCell>
                  <TableCell sx={{ ...monoText, fontSize: '0.8125rem' }}>{c.victim_account}</TableCell>
                  <TableCell sx={{ ...monoText, fontSize: '0.8125rem' }}>{c.payee_account ?? '—'}</TableCell>
                  <TableCell align="right" sx={monoText}>{rupees(c.amount)}</TableCell>
                  <TableCell><Tag tone={tone(c.trust_level)} testId={`complaint-level-${c.ref}`}>{c.trust_level} {LEVELS[c.trust_level]}</Tag>{c.is_late && <Tag tone="ochre"> late</Tag>}</TableCell>
                  <TableCell sx={{ color: 'text.secondary', maxWidth: 320 }}>{c.trust_note}</TableCell>
                  <TableCell align="right" sx={{ pr: 3 }}>
                    {c.trust_level !== 'L0' && <Button size="small" variant="outlined" data-testid={`complaint-trace-${c.ref}`} onClick={() => follow(c.ref)}>Follow the money</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>File a complaint</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {formError && <Alert severity="error" data-testid="complaints-form-error">{formError}</Alert>}
          <TextField label="Victim account" value={form.victim_account} onChange={(e) => setForm({ ...form, victim_account: e.target.value })} slotProps={{ htmlInput: { 'data-testid': 'complaints-victim' } }} />
          <TextField label="Payment IDs the victim sent (separate with commas)" value={form.txn_ids} onChange={(e) => setForm({ ...form, txn_ids: e.target.value })} slotProps={{ htmlInput: { 'data-testid': 'complaints-txns' } }}
            helperText="Only payments sent by the victim's own account are verified. Others are kept as tips." />
          <TextField select label="Scam type" value={form.scam_type} onChange={(e) => setForm({ ...form, scam_type: e.target.value })}>
            {SCAMS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
          </TextField>
          <TextField select label="Reported through" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>
            {CHANNELS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
          </TextField>
          <TextField label="NCRP acknowledgement number (optional)" value={form.ncrp_ack_no} onChange={(e) => setForm({ ...form, ncrp_ack_no: e.target.value })} />
          <TextField label="What happened (optional)" multiline rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setOpen(false)} sx={{ color: 'text.secondary' }}>Cancel</Button>
          <Button variant="contained" data-testid="complaints-submit" onClick={submit}>Save</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!trace} onClose={() => setTrace(null)} maxWidth="md" fullWidth>
        <DialogTitle>Where the money went: {trace?.ref}</DialogTitle>
        <DialogContent>
          {traceError && <Alert severity="error">{traceError}</Alert>}
          {trace && !traceError && trace.hops.length === 0 && <Typography color="text.secondary">Loading…</Typography>}
          {trace && trace.hops.length > 0 && (
            <Table size="small" data-testid="trace-table">
              <TableHead><TableRow><TableCell>Hop</TableCell><TableCell>Account</TableCell><TableCell>Arrived</TableCell><TableCell align="right">Received</TableCell><TableCell align="right">Passed on</TableCell><TableCell align="right">May still be there</TableCell></TableRow></TableHead>
              <TableBody>
                {trace.hops.map((h) => (
                  <TableRow key={h.account_id} data-testid={`trace-row-${h.account_id}`}>
                    <TableCell>{h.hop}</TableCell>
                    <TableCell sx={monoText}>{h.account_id}</TableCell>
                    <TableCell>{new Date(h.first_received_at).toLocaleString()}</TableCell>
                    <TableCell align="right">{rupees(h.received)}</TableCell>
                    <TableCell align="right">{rupees(h.forwarded)}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 600, color: h.remaining > 0 ? tokens.seal : 'inherit' }}>{rupees(h.remaining)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
            An estimate: money is assumed to leave an account in the order it arrived. The last column shows where a hold may still be worth asking for.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}><Button onClick={() => setTrace(null)}>Close</Button></DialogActions>
      </Dialog>
    </Box>
  );
};

export default Complaints;
