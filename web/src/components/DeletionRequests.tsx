import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, TextField, Typography } from '@mui/material';
import { API_ORIGIN } from '../lib/api';
import { tokens } from '../theme';
import { Panel, Tag } from './ui';

type Row = { id: number; status: 'pending' | 'done' | 'refused'; note: string | null; requestedAt: string; name: string; email: string; held: boolean };

/** Customers who asked for their personal details to be erased. Their reports are kept. */
const DeletionRequests: React.FC = () => {
  const [rows, setRows] = useState<Row[]>([]);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [error, setError] = useState('');
  const load = useCallback(() => {
    axios.get(`${API_ORIGIN}/api/admin/deletion-requests`, { withCredentials: true })
      .then((r) => setRows(r.data.requests ?? [])).catch(() => setError('Erasure requests could not be loaded.'));
  }, []);
  useEffect(load, [load]);
  const decide = async (id: number, decision: 'erase' | 'refuse') => {
    setError('');
    try { await axios.post(`${API_ORIGIN}/api/admin/deletion-requests/${id}`, { decision, note: notes[id] || undefined }, { withCredentials: true }); load(); }
    catch (e: any) { setError(e?.response?.data?.error ?? 'That did not work. Try again.'); }
  };
  const pending = rows.filter((r) => r.status === 'pending');
  return (
    <Panel flush title="Erasure requests" description="Erasing removes the customer's name, email and phone. It cannot be undone. Their reports are kept." sx={{ mt: 2.5 }}>
      {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
      {pending.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ px: 3, py: 2 }}>None waiting.</Typography>}
      {pending.map((r) => (
        <Box key={r.id} data-testid={`admin-erasure-${r.id}`} sx={{ display: 'flex', gap: 2, px: 3, py: 2, borderBottom: `1px solid ${tokens.rule}`, flexWrap: 'wrap', alignItems: 'center' }}>
          <Box sx={{ flex: 1, minWidth: 240 }}>
            <Typography sx={{ fontWeight: 600 }}>{r.name} {r.held && <Tag tone="ochre">On hold: a report is waiting</Tag>}</Typography>
            <Typography variant="body2" color="text.secondary">{r.email} · asked {new Date(r.requestedAt).toLocaleDateString()}</Typography>
          </Box>
          <TextField size="small" label="Reason if refusing" value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
          <Button variant="outlined" data-testid={`admin-erase-refuse-${r.id}`} disabled={(notes[r.id]?.trim().length ?? 0) < 5} onClick={() => decide(r.id, 'refuse')}>Refuse</Button>
          <Button variant="contained" color="error" data-testid={`admin-erase-${r.id}`} disabled={r.held} onClick={() => decide(r.id, 'erase')}>Erase</Button>
        </Box>
      ))}
    </Panel>
  );
};

export default DeletionRequests;
