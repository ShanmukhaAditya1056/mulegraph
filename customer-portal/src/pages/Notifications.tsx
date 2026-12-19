import { useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Stack, Typography } from '@mui/material';
import { Bell } from 'lucide-react';
import { EmptyState, PageHeader, Panel } from '../components/ui';
import { tokens } from '../theme';
import { CUSTOMER_API, problem } from '../lib/api';

export type Notice = { id: number; ref: string | null; title: string; body: string; read: boolean; at: string };

/** What happened to your reports. Opening the page marks everything read. */
export default function Notifications({ version, onRead }: { version: number; onRead: () => void }) {
  const [rows, setRows] = useState<Notice[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    axios.get(`${CUSTOMER_API}/notifications`).then(async (r) => {
      setRows(r.data.notifications);
      if (r.data.unread) { await axios.post(`${CUSTOMER_API}/notifications/read`); onRead(); }
    }).catch((e) => setError(problem(e).message));
  }, [version, onRead]);
  return (
    <Box>
      <PageHeader title="Notifications" titleTestId="notifications-heading" description="What happened to your reports." />
      {error && <Alert severity="error" data-testid="notifications-error">{error}</Alert>}
      {rows?.length === 0 && <Panel><EmptyState testId="no-notifications" icon={<Bell size={28} />} title="Nothing yet" body="You will see here when your bank acts on a report." /></Panel>}
      {rows && rows.length > 0 && <Panel flush>{rows.map((n) => (
        <Stack key={n.id} spacing={0.25} data-testid={`notification-${n.id}`} sx={{ px: 3, py: 2, borderBottom: `1px solid ${tokens.rule}` }}>
          <Typography sx={{ fontWeight: n.read ? 500 : 700 }}>{n.title}</Typography>
          <Typography variant="body2">{n.body}</Typography>
          <Typography variant="caption" color="text.secondary">{new Date(n.at).toLocaleString()}</Typography>
        </Stack>
      ))}</Panel>}
    </Box>
  );
}
