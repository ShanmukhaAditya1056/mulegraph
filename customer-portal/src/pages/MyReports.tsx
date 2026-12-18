import { EmptyState, PageHeader, Panel } from '../components/ui';
import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material';
import { ClipboardList } from 'lucide-react';
import { tokens } from '../theme';
import { Link as RouterLink } from 'react-router-dom';
import { CUSTOMER_API, inr, problem, type Report } from '../lib/api';
import ReportMessages from '../components/ReportMessages';

const STATUS: Record<Report['status'], { label: string; color: 'default' | 'success' | 'warning' | 'error' }> = {
  received: { label: 'Received. Waiting for your bank', color: 'warning' },
  verified: { label: 'Verified by your bank', color: 'success' },
  not_accepted: { label: 'Not accepted by your bank', color: 'error' },
  withdrawn: { label: 'Withdrawn', color: 'default' },
};

/** The customer's own reports and one simple status for each. Nothing internal is ever shown here. */
export default function MyReports() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState('');
  const [talking, setTalking] = useState<string | null>(null);
  const load = useCallback(() => {
    axios.get(`${CUSTOMER_API}/reports`).then((r) => setReports(r.data.reports)).catch((e) => setError(problem(e).message));
  }, []);
  useEffect(load, [load]);
  const withdraw = async (ref: string) => {
    setError('');
    try { await axios.post(`${CUSTOMER_API}/reports/${ref}/withdraw`); load(); } catch (e) { setError(problem(e).message); }
  };
  return (
    <Box>
      <PageHeader title="My reports" titleTestId="reports-heading" description="Your reports and where each one stands. Your bank contacts you if it needs anything." />
      {error && <Alert severity="error" data-testid="reports-error">{error}</Alert>}
      {reports?.length === 0 && (
        <Panel><EmptyState testId="no-reports" icon={<ClipboardList size={28} />} title="You have not reported anything" action={<Button component={RouterLink} to="/report" variant="contained" size="small">Report a scam</Button>} /></Panel>
      )}
      {reports && reports.length > 0 && <Panel flush>{reports.map((r) => (
        <Stack key={r.ref} spacing={0.5} data-testid={`report-${r.ref}`} sx={{ px: 3, py: 2, borderBottom: `1px solid ${tokens.rule}` }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography sx={{ fontWeight: 600 }}>{r.ref}</Typography>
            <Chip size="small" color={STATUS[r.status].color} label={STATUS[r.status].label} data-testid={`status-${r.ref}`} />
          </Stack>
          <Typography variant="body2" color="text.secondary">{inr(r.amount)} · UTR {r.utr} · {r.bank} · {new Date(r.submittedAt).toLocaleString()} · {r.files} file{r.files === 1 ? '' : 's'}</Typography>
          <Stack direction="row" spacing={1}>
            <Button size="small" onClick={() => setTalking(talking === r.ref ? null : r.ref)} data-testid={`messages-open-${r.ref}`}>Messages with your bank</Button>
            {r.canWithdraw && <Button size="small" onClick={() => withdraw(r.ref)} data-testid={`withdraw-${r.ref}`}>Withdraw this report</Button>}
          </Stack>
          {talking === r.ref && <ReportMessages reportRef={r.ref} />}
        </Stack>
      ))}</Panel>}
    </Box>
  );
}
