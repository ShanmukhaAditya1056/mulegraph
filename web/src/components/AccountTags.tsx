import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Chip, MenuItem, TextField, Typography } from '@mui/material';
import { Panel } from './ui';
import { API_ORIGIN } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { BANK_DESK, CASE_WORKERS, hasRole } from '../lib/roles';

type TagRow = { tag: string; reason: string; expires_at: string; set_by_name: string };
const NAMES: Record<string, string> = { merchant: 'Merchant', legit_collection: 'Legitimate collection', whitelisted: 'Whitelisted' };

/** Why an account that many people pay may be fine, and whether another organisation knows it as a mule's. */
const AccountTags: React.FC<{ accountId: string }> = ({ accountId }) => {
  const { profile } = useAuth();
  const canTag = hasRole(profile, [...CASE_WORKERS, ...BANK_DESK]);
  const [tags, setTags] = useState<TagRow[]>([]);
  const [listed, setListed] = useState(false);
  const [form, setForm] = useState({ tag: 'merchant', reason: '' });
  const [error, setError] = useState<string | null>(null);
  const url = `${API_ORIGIN}/api/accounts/${encodeURIComponent(accountId)}/tags`;

  const load = useCallback(() => {
    setError(null);
    axios.get(url, { withCredentials: true }).then((r) => { setTags(r.data.tags); setListed(r.data.listed_by_other_organisation); }).catch(() => { setTags([]); setListed(false); });
  }, [url]);
  useEffect(load, [load]);

  const call = async (fn: () => Promise<unknown>) => {
    try { await fn(); load(); setForm((f) => ({ ...f, reason: '' })); }
    catch (e: any) { setError(e?.response?.data?.error ?? 'That did not work. Try again.'); }
  };

  return (
    <Panel title="Tags" description="A tagged shop or collection is not rated High for having many senders alone." sx={{ mb: 2.5 }} bodySx={{ pt: 2 }}>
      {listed && <Alert severity="warning" data-testid="shared-indicator" sx={{ mb: 2 }}>Another organisation has confirmed this UPI ID as a mule's.</Alert>}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: canTag ? 2 : 0 }}>
        {tags.length === 0 && <Typography variant="body2" color="text.secondary">No tags.</Typography>}
        {tags.map((t) => (
          <Chip key={t.tag} data-testid={`tag-${t.tag}`} label={`${NAMES[t.tag]}: ${t.reason} (until ${new Date(t.expires_at).toLocaleDateString()}, ${t.set_by_name})`}
            onDelete={canTag ? () => call(() => axios.delete(`${url}/${t.tag}`, { withCredentials: true })) : undefined} />
        ))}
      </Box>
      {canTag && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <TextField select size="small" label="Tag" value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })} sx={{ minWidth: 200 }}>
            {Object.entries(NAMES).map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
          </TextField>
          <TextField size="small" label="Why (30 days)" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} sx={{ flex: 1, minWidth: 220 }} slotProps={{ htmlInput: { 'data-testid': 'tag-reason' } }} />
          <Button variant="outlined" data-testid="tag-add" disabled={form.reason.trim().length < 5} onClick={() => call(() => axios.post(url, form, { withCredentials: true }))}>Add tag</Button>
        </Box>
      )}
    </Panel>
  );
};

export default AccountTags;
