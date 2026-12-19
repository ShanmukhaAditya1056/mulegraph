import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import { CUSTOMER_API, problem } from '../lib/api';

type Message = { id: number; fromBank: boolean; body: string; at: string };

/** Questions and answers with the bank about one report. */
export default function ReportMessages({ reportRef }: { reportRef: string }) {
  const [rows, setRows] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const url = `${CUSTOMER_API}/reports/${reportRef}/messages`;
  const load = useCallback(() => {
    axios.get(url).then((r) => setRows(r.data.messages)).catch((e) => setError(problem(e).message));
  }, [url]);
  useEffect(load, [load]);
  const send = async () => {
    setError('');
    try { await axios.post(url, { body: text.trim() }); setText(''); load(); } catch (e) { setError(problem(e).message); }
  };
  return (
    <Stack spacing={1} data-testid={`messages-${reportRef}`} sx={{ py: 1 }}>
      {rows.map((m) => (
        <Typography key={m.id} variant="body2"><strong>{m.fromBank ? 'Your bank' : 'You'}</strong> · {new Date(m.at).toLocaleString()}<br />{m.body}</Typography>
      ))}
      <Stack direction="row" spacing={1}>
        <TextField size="small" fullWidth label="Message to your bank" value={text} onChange={(e) => setText(e.target.value)} slotProps={{ htmlInput: { 'data-testid': `message-input-${reportRef}`, maxLength: 2000 } }} />
        <Button variant="outlined" onClick={send} disabled={!text.trim()} data-testid={`message-send-${reportRef}`}>Send</Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}
