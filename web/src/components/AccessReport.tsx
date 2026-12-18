import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Box, Typography } from '@mui/material';
import { Panel } from './ui';
import { tokens, monoText } from '../theme';
import { API_ORIGIN } from '../lib/api';

type View = { user_id: number; name: string; account_id: string; views: number; last_viewed: string };

/** Accounts someone opened in the last 7 days although no alert, case or complaint is about them. */
const AccessReport: React.FC = () => {
  const [views, setViews] = useState<View[] | null>(null);
  useEffect(() => { axios.get(`${API_ORIGIN}/api/access-report`, { withCredentials: true }).then((r) => setViews(r.data.views)).catch(() => setViews(null)); }, []);
  if (!views) return null;
  return (
    <Panel title="Unusual access, last 7 days" description="Views of accounts with no alert, case or complaint. Worth asking about, not proof of anything." sx={{ mb: 3 }} bodySx={{ pt: 1 }}>
      {views.length === 0 && <Typography variant="body2" color="text.secondary" data-testid="access-report-empty">None.</Typography>}
      {views.map((v) => (
        <Box key={`${v.user_id}-${v.account_id}`} data-testid="access-report-row" sx={{ display: 'flex', gap: 2, py: 1, borderBottom: `1px solid ${tokens.rule}` }}>
          <Typography variant="body2" sx={{ flex: 1 }}>{v.name}</Typography>
          <Typography variant="body2" sx={monoText}>{v.account_id}</Typography>
          <Typography variant="caption" color="text.secondary">{v.views}× · {new Date(v.last_viewed).toLocaleString()}</Typography>
        </Box>
      ))}
    </Panel>
  );
};

export default AccessReport;
