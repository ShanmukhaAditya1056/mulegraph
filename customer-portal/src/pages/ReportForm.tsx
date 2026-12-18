import { PageHeader, Panel } from '../components/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Checkbox, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import { Link as RouterLink, Navigate } from 'react-router-dom';
import { CUSTOMER_API, problem } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import Turnstile from '../components/Turnstile';

interface Bank { id: number; name: string; other: boolean }
const SCAMS: [string, string][] = [
  ['task_scam', 'Paid for online tasks or jobs'], ['investment', 'Investment or trading'], ['customer_care', 'Fake customer care'],
  ['loan_app', 'Loan app'], ['purchase_dispute', 'Online purchase'], ['other', 'Something else'],
];
export const MAX_FILES = 3;
export const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'application/pdf'];

/** Why a file cannot be attached, or null. Checked here for a quick answer; the server checks the file again. */
export const fileProblem = (f: { name: string; size: number; type: string }): string | null =>
  !TYPES.includes(f.type) ? `${f.name}: only PNG, JPEG or PDF files.` : f.size > MAX_BYTES ? `${f.name}: over 5 MB.` : f.size === 0 ? `${f.name}: the file is empty.` : null;

/** The one thing a customer does here: report a scam payment, once, and leave. */
export default function ReportForm() {
  const { customer } = useAuth();
  const [banks, setBanks] = useState<Bank[]>([]);
  const [f, setF] = useState({ bank: '', utr: '', amount: '', paidAt: '', sender: '', receiver: '', scam: '', ncrp: '', description: '' });
  const [files, setFiles] = useState<File[]>([]);
  const [declared, setDeclared] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ref: string; failed: File[]; duplicate: boolean } | null>(null);
  const idem = useRef(crypto.randomUUID());
  const onToken = useCallback((t: string | null) => setToken(t), []);

  useEffect(() => { axios.get(`${CUSTOMER_API}/banks`).then((r) => setBanks(r.data.banks ?? [])).catch(() => setError('The list of banks could not be loaded. Reload the page.')); }, []);

  if (customer && !customer.phoneVerified) return <Navigate to="/phone" replace />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const pick = (list: FileList | null) => {
    const next = [...files, ...Array.from(list ?? [])];
    const bad = next.map(fileProblem).find(Boolean);
    if (bad) return setError(bad);
    if (next.length > MAX_FILES) return setError(`At most ${MAX_FILES} files.`);
    setError(''); setFiles(next);
  };
  const uploadAll = async (ref: string, list: File[]) => {
    const failed: File[] = [];
    for (const file of list) {
      try { await axios.post(`${CUSTOMER_API}/reports/${ref}/evidence`, file, { params: { name: file.name }, headers: { 'Content-Type': file.type } }); }
      catch { failed.push(file); }
    }
    return failed;
  };

  const valid = f.bank && f.utr.trim().length >= 6 && Number(f.amount) > 0 && f.paidAt && f.sender.trim() && f.receiver.trim() && f.scam && declared && token;
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const res = await axios.post(`${CUSTOMER_API}/reports`, {
        bank_org_id: Number(f.bank), utr: f.utr.trim(), amount: Number(f.amount), paid_at: new Date(f.paidAt).toISOString(),
        sender: f.sender.trim(), receiver: f.receiver.trim(), scam_type: f.scam, ncrp_ack_no: f.ncrp.trim() || undefined,
        description: f.description.trim() || undefined, declaration: true, captcha_token: token,
      }, { headers: { 'Idempotency-Key': idem.current } });
      const failed = await uploadAll(res.data.ref, res.data.duplicate ? [] : files);
      setDone({ ref: res.data.ref, failed, duplicate: Boolean(res.data.duplicate) });
    } catch (e) {
      setError(problem(e).message);
      setToken(null); setCaptchaKey((k) => k + 1); // a captcha token works once
    } finally { setBusy(false); }
  };
  const retry = async () => {
    if (!done) return;
    setBusy(true);
    const failed = await uploadAll(done.ref, done.failed);
    setDone({ ...done, failed }); setBusy(false);
  };

  if (done) return (
    <Box data-testid="report-done">
      <PageHeader title="Report received" />
      <Panel><Stack spacing={2}>
      <Alert severity="success">
        {done.duplicate ? 'You had already reported this payment. ' : ''}Your reference is <b data-testid="report-ref">{done.ref}</b>. Keep it. Your bank will check the report; you do not need to do anything else.
      </Alert>
      {done.failed.length > 0 && (
        <Alert severity="warning" data-testid="upload-failed" action={<Button color="inherit" size="small" onClick={retry} disabled={busy} data-testid="retry-upload">Try again</Button>}>
          Your report is saved, but {done.failed.length} file{done.failed.length > 1 ? 's' : ''} could not be uploaded: {done.failed.map((x) => x.name).join(', ')}.
        </Alert>
      )}
      <Typography color="text.secondary">This does not freeze any account and is not a police complaint. If money is leaving your account right now, call your bank and the 1930 cyber helpline.</Typography>
      <Button component={RouterLink} to="/reports" variant="outlined" data-testid="see-my-reports" sx={{ alignSelf: 'flex-start' }}>See my reports</Button>
      </Stack></Panel>
    </Box>
  );

  return (
    <Box>
      <PageHeader title="Report a scam payment" titleTestId="report-heading"
        description="Tell us about one payment you made to a scammer. Your bank will check it. This does not freeze any account, and it is not a police complaint. If money is leaving your account right now, call your bank and the 1930 cyber helpline." />
      <Panel sx={{ maxWidth: 640 }}><Stack spacing={2.5}>
      <TextField select label="Your bank" value={f.bank} onChange={set('bank')} slotProps={{ select: { native: true }, inputLabel: { shrink: true }, htmlInput: { 'data-testid': 'input-bank' } }} helperText="The bank your money left from">
        <option value="">Choose a bank</option>
        {banks.map((b) => <option key={b.id} value={String(b.id)}>{b.name}</option>)}
      </TextField>
      <TextField label="UTR / transaction ID" value={f.utr} onChange={set('utr')} slotProps={{ htmlInput: { 'data-testid': 'input-utr', maxLength: 30 } }} helperText="From your payment app or bank SMS (6 to 30 letters and digits)" />
      <TextField label="Amount (₹)" type="number" value={f.amount} onChange={set('amount')} slotProps={{ htmlInput: { 'data-testid': 'input-amount', min: 1, step: '0.01' } }} />
      <TextField label="When you paid" type="datetime-local" value={f.paidAt} onChange={set('paidAt')} slotProps={{ inputLabel: { shrink: true }, htmlInput: { 'data-testid': 'input-paid-at' } }} />
      <TextField label="Your UPI ID or account you paid from" value={f.sender} onChange={set('sender')} slotProps={{ htmlInput: { 'data-testid': 'input-sender' } }} />
      <TextField label="Scammer's UPI ID, phone or account" value={f.receiver} onChange={set('receiver')} slotProps={{ htmlInput: { 'data-testid': 'input-receiver' } }} />
      <TextField select label="What kind of scam" value={f.scam} onChange={set('scam')} slotProps={{ select: { native: true }, inputLabel: { shrink: true }, htmlInput: { 'data-testid': 'input-scam' } }}>
        <option value="">Choose one</option>
        {SCAMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </TextField>
      <TextField label="NCRP acknowledgement number (if you have one)" value={f.ncrp} onChange={set('ncrp')} slotProps={{ htmlInput: { 'data-testid': 'input-ncrp' } }} />
      <TextField label="What happened" multiline rows={3} value={f.description} onChange={set('description')} slotProps={{ htmlInput: { 'data-testid': 'input-description', maxLength: 2000 } }} />
      <div>
        <Button variant="outlined" component="label" disabled={files.length >= MAX_FILES} data-testid="pick-files">
          Add a screenshot or PDF
          <input hidden type="file" accept="image/png,image/jpeg,application/pdf" multiple onChange={(e) => { pick(e.target.files); e.target.value = ''; }} data-testid="input-files" />
        </Button>
        <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>Up to {MAX_FILES} files, 5 MB each. PNG, JPEG or PDF.</Typography>
        {files.map((x, i) => (
          <Stack key={`${x.name}-${i}`} direction="row" spacing={1} sx={{ alignItems: 'center' }} data-testid={`file-${i}`}>
            <Typography variant="body2">{x.name}</Typography>
            <Button size="small" onClick={() => setFiles(files.filter((_, j) => j !== i))}>Remove</Button>
          </Stack>
        ))}
      </div>
      <FormControlLabel control={<Checkbox checked={declared} onChange={(e) => setDeclared(e.target.checked)} slotProps={{ input: { 'data-testid': 'input-declaration' } as React.InputHTMLAttributes<HTMLInputElement> }} />}
        label="I confirm this report is true. I know a false report can be refused and can lead to legal action." />
      <Turnstile onToken={onToken} resetKey={captchaKey} />
      {error && <Alert severity="error" data-testid="report-error">{error}</Alert>}
      <Button variant="contained" size="large" onClick={submit} disabled={busy || !valid} data-testid="submit-report">Submit report</Button>
      </Stack></Panel>
    </Box>
  );
}
