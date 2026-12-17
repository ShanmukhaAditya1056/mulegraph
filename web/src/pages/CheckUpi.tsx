import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Box, Button, InputAdornment, TextField, Typography } from '@mui/material';
import { Search } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { PageHeader, Panel } from '../components/ui';
import { API_ORIGIN } from '../lib/api';

/** Same as the Android "Check UPI" tab: type a UPI ID or account ID, open that account. */
const CheckUpi: React.FC = () => {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);

  // Recent checks come from the server's audit log, so web and phone show the same list.
  useEffect(() => {
    axios.get(`${API_ORIGIN}/api/me/recent-checks`, { withCredentials: true })
      .then((res) => setRecent(res.data.checks))
      .catch(() => setRecent([]));
  }, []);

  const check = async (value?: string) => {
    const text = (value ?? q).trim();
    if (!text) return setMessage('Enter a UPI ID or account ID.');
    setChecking(true);
    setMessage(null);
    try {
      const res = await axios.get(`${API_ORIGIN}/api/accounts/lookup`, { params: { q: text }, withCredentials: true });
      navigate(`/investigations/${encodeURIComponent(res.data.account_id)}`);
    } catch (e) {
      setMessage(axios.isAxiosError(e) && e.response?.status === 404
        ? `No payments found for "${text}". Check the spelling; UPI IDs look like name@okaxis.`
        : 'Could not check that ID. Try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 720 }}>
      <PageHeader title="Check a UPI ID" titleTestId="checkupi-heading" description="Look up a UPI ID or account ID in the payments data and open its investigation." />
      <Panel sx={{ mb: 2.5 }}>
        <Box component="form" onSubmit={(e) => { e.preventDefault(); void check(); }} sx={{ display: 'flex', gap: 1.5 }}>
          <TextField
            fullWidth size="small" value={q} onChange={(e) => setQ(e.target.value)} placeholder="name@okaxis or account ID"
            slotProps={{
              htmlInput: { 'data-testid': 'checkupi-input', 'aria-label': 'UPI ID or account ID' },
              input: { startAdornment: <InputAdornment position="start"><Search size={16} /></InputAdornment> },
            }}
          />
          <Button data-testid="checkupi-submit" type="submit" variant="contained" disabled={checking}>{checking ? 'Checking…' : 'Check'}</Button>
        </Box>
        {message && <Typography data-testid="checkupi-message" variant="body2" sx={{ color: tokens.seal, mt: 1.5 }}>{message}</Typography>}
      </Panel>
      {recent.length > 0 && (
        <Panel title="Recent checks" description="From your activity log">
          {recent.map((r) => (
            <Box key={r} component="button" type="button" onClick={() => void check(r)}
              sx={{ ...monoText, display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 0, borderBottom: `1px solid ${tokens.rule}`, py: 1.25, cursor: 'pointer', color: 'inherit' }}>
              {r}
            </Box>
          ))}
        </Panel>
      )}
    </Box>
  );
};

export default CheckUpi;
