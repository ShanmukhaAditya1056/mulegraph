import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import { Scale } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { EmptyState, PageHeader, Panel, Tag } from '../components/ui';
import { API_ORIGIN, connectSocket } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { BANK_DESK, CASE_WORKERS, hasRole } from '../lib/roles';

type Appeal = {
  id: number; ref: string; action_id: number; case_id: string; account_id: string; reason: string; status: string; deadline: string;
  overdue: boolean; files: { id: number; name: string }[]; type: string; amount: string | null; filed_by_name: string; decided_by_name: string | null; decision_note: string | null;
};

/** Objections to a hold or freeze. The bank desk records one; an investigator of the case decides it. */
const Appeals: React.FC = () => {
  const { profile } = useAuth();
  const desk = hasRole(profile, BANK_DESK);
  const worker = hasRole(profile, CASE_WORKERS);
  const [rows, setRows] = useState<Appeal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filing, setFiling] = useState({ action_id: '', reason: '' });
  const [deciding, setDeciding] = useState<{ appeal: Appeal; decision: 'upheld' | 'released' } | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(() => {
    axios.get(`${API_ORIGIN}/api/appeals`, { withCredentials: true }).then((r) => setRows(r.data.appeals)).catch(() => setError('Appeals could not be loaded.'));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    const socket = connectSocket();
    socket.on('case_updated', load);
    socket.on('appeal_overdue', load);
    return () => { socket.disconnect(); };
  }, [load]);

  const post = async (path: string, body: object) => {
    setError(null);
    try { await axios.post(`${API_ORIGIN}/api/appeals${path}`, body, { withCredentials: true }); load(); return true; }
    catch (e: any) { setError(e?.response?.data?.error ?? 'That did not work. Try again.'); return false; }
  };

  const upload = async (id: number, file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      await axios.post(`${API_ORIGIN}/api/appeals/${id}/files`, file, { params: { name: file.name }, headers: { 'Content-Type': 'application/octet-stream' }, withCredentials: true });
      load();
    } catch (e: any) { setError(e?.response?.data?.error ?? 'The file could not be uploaded.'); }
  };
  const download = async (id: number, f: { id: number; name: string }) => {
    try {
      const r = await axios.get(`${API_ORIGIN}/api/appeals/${id}/files/${f.id}`, { responseType: 'blob', withCredentials: true });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(r.data);
      a.download = f.name;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch { setError('The file could not be downloaded.'); }
  };

  return (
    <Box>
      <PageHeader title="Appeals" titleTestId="appeals-heading"
        description="An account holder objects to a hold at their bank. The investigator upholds it, or asks for its release, which a supervisor and the bank still have to approve." />
      {error && <Alert severity="error" data-testid="appeals-error" sx={{ mb: 2 }}>{error}</Alert>}
      {desk && (
        <Panel title="Record an appeal" sx={{ mb: 3 }} bodySx={{ pt: 2 }}>
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <TextField size="small" label="Hold request number" type="number" value={filing.action_id} onChange={(e) => setFiling({ ...filing, action_id: e.target.value })} slotProps={{ htmlInput: { 'data-testid': 'appeal-action' } }} />
            <TextField size="small" sx={{ flex: 1, minWidth: 260 }} label="Why the holder says it is wrong" value={filing.reason} onChange={(e) => setFiling({ ...filing, reason: e.target.value })} slotProps={{ htmlInput: { 'data-testid': 'appeal-reason' } }} />
            <Button variant="contained" data-testid="appeal-submit" disabled={!filing.action_id || filing.reason.trim().length < 10}
              onClick={async () => { if (await post('', { action_id: Number(filing.action_id), reason: filing.reason })) setFiling({ action_id: '', reason: '' }); }}>Record</Button>
          </Box>
        </Panel>
      )}
      {rows?.length === 0 && <Panel><EmptyState testId="appeals-empty" icon={<Scale size={28} />} title="No appeals" body="Appeals against holds show up here." /></Panel>}
      {rows && rows.length > 0 && (
        <Panel flush>
          {rows.map((a) => (
            <Box key={a.id} data-testid={`appeal-row-${a.id}`} sx={{ display: 'flex', gap: 2, px: 3, py: 2, borderBottom: `1px solid ${tokens.rule}`, flexWrap: 'wrap', alignItems: 'center' }}>
              <Box sx={{ flex: 1, minWidth: 260 }}>
                <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Tag tone={a.status === 'released' ? 'verdigris' : a.status === 'upheld' ? 'seal' : 'ochre'} testId={`appeal-status-${a.id}`}>{a.status}</Tag>
                  <Typography sx={{ fontWeight: 600 }}>{a.ref}</Typography>
                  <Typography sx={{ ...monoText, fontSize: '0.8125rem' }}>{a.account_id}</Typography>
                  <Tag tone="thread">{a.case_id}</Tag>
                  {a.overdue && <Tag tone="seal">past deadline</Tag>}
                </Box>
                <Typography variant="body2" sx={{ mt: 0.5 }}>{a.reason}</Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {a.type === 'hold' ? `Hold ₹${Number(a.amount).toLocaleString('en-IN')}` : 'Debit freeze'} (request #{a.action_id}) · filed by {a.filed_by_name} · decide by {new Date(a.deadline).toLocaleDateString()}
                  {a.decided_by_name ? ` · decided by ${a.decided_by_name}: ${a.decision_note}` : ''}
                </Typography>
                {a.files.map((f) => <Button key={f.id} size="small" data-testid={`appeal-file-${f.id}`} onClick={() => download(a.id, f)}>{f.name}</Button>)}
                {desk && a.status === 'open' && a.files.length < 3 && (
                  <Button size="small" variant="outlined" component="label" data-testid={`appeal-attach-${a.id}`}>
                    Attach file
                    <input hidden type="file" accept=".png,.jpg,.jpeg,.pdf" onChange={(e) => { void upload(a.id, e.target.files?.[0]); e.target.value = ''; }} />
                  </Button>
                )}
              </Box>
              {worker && a.status === 'open' && (
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <Button size="small" variant="contained" data-testid={`appeal-uphold-${a.id}`} onClick={() => { setDeciding({ appeal: a, decision: 'upheld' }); setNote(''); }}>Uphold hold</Button>
                  <Button size="small" variant="outlined" data-testid={`appeal-release-${a.id}`} onClick={() => { setDeciding({ appeal: a, decision: 'released' }); setNote(''); }}>Ask for release</Button>
                </Box>
              )}
            </Box>
          ))}
        </Panel>
      )}
      <Dialog open={!!deciding} onClose={() => setDeciding(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{deciding?.decision === 'upheld' ? 'Uphold the hold' : 'Ask for release'}</DialogTitle>
        <DialogContent sx={{ mt: 1 }}>
          <TextField fullWidth multiline rows={3} label="Reason (required)" value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { 'data-testid': 'appeal-note' } }} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setDeciding(null)} sx={{ color: 'text.secondary' }}>Cancel</Button>
          <Button variant="contained" data-testid="appeal-decide" disabled={note.trim().length < 5}
            onClick={async () => { if (deciding && await post(`/${deciding.appeal.id}/decision`, { decision: deciding.decision, note })) setDeciding(null); }}>Save</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default Appeals;
