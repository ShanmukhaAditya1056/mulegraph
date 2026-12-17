import React, { useEffect, useState } from 'react';
import { Box, Grid, InputAdornment, TextField, Typography } from '@mui/material';
import { Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { tokens, fonts, monoText } from '../theme';
import { EmptyState, PageHeader, Panel } from '../components/ui';
import ModelExplanation from '../components/ModelExplanation';
import PaymentGraph from '../components/PaymentGraph';
import { networkElements } from '../components/paymentGraphData';
import { API_ORIGIN } from '../lib/api';

const AIExplanation: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const accountId = searchParams.get('account') ?? '';
  const [searchInput, setSearchInput] = useState(accountId);
  const [neighbors, setNeighbors] = useState<number | null>(null);
  const [elements, setElements] = useState<any[] | null>(null); // null: loading or failed

  useEffect(() => {
    if (!accountId) return;
    let stale = false;
    const get = (path: string) => axios.get(`${API_ORIGIN}/api/accounts/${encodeURIComponent(accountId)}${path}`, { withCredentials: true });
    // Distinct payers plus distinct payees, as on the account and report pages.
    get('')
      .then((res) => { if (!stale) setNeighbors((res.data.stats?.unique_senders ?? 0) + (res.data.stats?.unique_receivers ?? 0)); })
      .catch(() => { if (!stale) setNeighbors(null); });
    get('/network')
      .then((res) => { if (!stale) setElements(networkElements(res.data.edges ?? [], accountId)); })
      .catch(() => { if (!stale) setElements(null); });
    return () => { stale = true; };
  }, [accountId]);

  const open = () => {
    const id = searchInput.trim();
    if (id) setSearchParams({ account: id });
  };

  return (
    <Box>
      <PageHeader
        title="AI risk explanation"
        description={accountId
          ? <>What the model found for account <Box data-testid="explanation-account-id" component="span" sx={{ ...monoText, fontWeight: 600, color: tokens.ink }}>{accountId}</Box></>
          : 'Why the model scored an account the way it did.'}
        actions={
          <TextField
            size="small"
            placeholder="Account ID, then Enter"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && open()}
            sx={{ width: { xs: '100%', sm: 260 } }}
            slotProps={{
              htmlInput: { 'data-testid': 'explanation-search', 'aria-label': 'Account ID', style: { fontFamily: fonts.mono } },
              input: { startAdornment: <InputAdornment position="start"><Search size={16} color={tokens.muted} /></InputAdornment> },
            }}
          />
        }
      />

      {!accountId ? (
        <Panel><EmptyState testId="explanation-empty" icon={<Search size={36} />} title="No account selected" body="Enter an account ID to see its model result." /></Panel>
      ) : (
        <Grid container spacing={2.5}>
          <Grid size={{ xs: 12, lg: 6 }}><ModelExplanation accountId={accountId} /></Grid>
          <Grid size={{ xs: 12, lg: 6 }}>
            <Panel
              title="Payment network"
              description={<><span data-testid="explanation-direct-neighbors">{neighbors ?? '—'}</span> accounts paid it or were paid by it</>}
              sx={{ height: '100%' }}
            >
              <Box data-testid="explanation-graph" sx={{ height: 380, border: `1px solid ${tokens.rule}`, borderRadius: 1, overflow: 'hidden', bgcolor: tokens.white }}>
                {elements?.length ? (
                  <PaymentGraph elements={elements} qaKey="explanation" interactive={false} />
                ) : (
                  <Typography variant="body2" sx={{ color: 'text.secondary', p: 3 }}>No payment network to show.</Typography>
                )}
              </Box>
            </Panel>
          </Grid>
        </Grid>
      )}
    </Box>
  );
};

export default AIExplanation;
