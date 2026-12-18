import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import {
  Box,
  Grid,
  Card,
  Typography,
  TextField,
  Button,
  Tabs,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  InputAdornment,
  alpha,
} from '@mui/material';
import { Network, Search } from 'lucide-react';
import { tokens, fonts, monoText, scoreColor } from '../theme';
import { PageHeader, Panel, RiskChip, ScoreRing } from '../components/ui';
import AccountTags from '../components/AccountTags';
import PaymentGraph from '../components/PaymentGraph';
import ModelExplanation from '../components/ModelExplanation';
import { networkElements } from '../components/paymentGraphData';
import { API_ORIGIN } from '../lib/api';

const Fact: React.FC<{ label: string; value: React.ReactNode; testId: string; mono?: boolean }> = ({ label, value, testId, mono }) => (
  <Box sx={{ py: 1.25, borderBottom: `1px solid ${tokens.rule}` }}>
    <Typography variant="caption" component="div">{label}</Typography>
    <Typography data-testid={testId} sx={{ fontWeight: 600, fontSize: '1rem', mt: 0.25, ...(mono ? monoText : { fontVariantNumeric: 'tabular-nums' }) }}>
      {value}
    </Typography>
  </Box>
);

const riskVerdict = (score: number) =>
  score >= 70
    ? { title: 'Potential Network Risk', body: 'This account moves money the way mule accounts do.' }
    : score >= 40
      ? { title: 'Some network risk', body: 'Some of its patterns match mule accounts. Worth a closer look.' }
      : { title: 'Low network risk', body: 'Little about this account looks like a mule account so far.' };

const AccountInvestigation: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [tabIndex, setTabIndex] = React.useState(0);
  const [account, setAccount] = useState<any>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [networkData, setNetworkData] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState(id || '');
  const [missing, setMissing] = useState(false);

  // Opening another /investigations/:id keeps this component mounted, so follow the address.
  useEffect(() => { if (id) setSearchQuery(id); }, [id]);

  useEffect(() => {
    // Typing fetches on every keystroke; a slower reply for an earlier, partial ID must not
    // overwrite the account the investigator ends up on.
    let stale = false;
    const fetchData = async () => {
      if (!searchQuery) return;
      try {
        const [accRes, txRes, netRes] = await Promise.all([
          axios.get(`${API_ORIGIN}/api/accounts/${searchQuery}`, { withCredentials: true }),
          axios.get(`${API_ORIGIN}/api/accounts/${searchQuery}/timeline`, { withCredentials: true }),
          axios.get(`${API_ORIGIN}/api/accounts/${searchQuery}/network`, { withCredentials: true })
        ]);
        if (stale) return;

        setMissing(false);
        setAccount(accRes.data);
        setTransactions(txRes.data.timeline.map((tx: any) => ({
          id: tx.transaction_id,
          txId: tx.transaction_id.substring(0, 8),
          date: new Date(tx.timestamp).toLocaleString(),
          sender: tx.sender_id,
          receiver: tx.receiver_id,
          amount: `₹${parseFloat(tx.amount).toLocaleString()}`,
          risk: parseFloat(tx.amount) > 100000 ? 'High' : parseFloat(tx.amount) > 50000 ? 'Medium' : 'Low'
        })));
        
        setNetworkData(networkElements(netRes.data.edges ?? [], searchQuery));
      } catch (err: any) {
        console.error("Failed to load account data", err);
        if (stale) return;
        // Never leave the previous account's numbers under another ID.
        setAccount(null);
        setTransactions([]);
        setNetworkData([]);
        setMissing(err?.response?.status === 404);
      }
    };
    fetchData();
    return () => { stale = true; };
  }, [searchQuery]);

  const handleSearch = () => {
     if (searchQuery) navigate(`/investigations/${encodeURIComponent(searchQuery)}`);
  };

  // Scores from account_risk (see api/db/migrations/004_account_risk_ml.sql), all 0-100.
  const risk = account?.risk;
  const scores = {
    behavior: Math.round(Number(risk?.rule_score ?? 0)),
    network: Math.round(100 * Math.min(Number(risk?.senders ?? 0), 20) / 20),
    anomaly: Math.round(100 * Number(risk?.ml_probability ?? 0)),
    overall: Math.round(Number(risk?.score ?? 0)),
  };
  const verdict = riskVerdict(scores.overall);

  return (
    <Box>
      <PageHeader title="Account investigation" description="Look up one account: who it pays, who pays it, and how its risk adds up." />

      <Card sx={{ mb: 2.5, p: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <TextField
          fullWidth
          placeholder="Enter UPI ID or Account ID"
          size="small"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          slotProps={{
            htmlInput: { 'data-testid': 'investigation-search', style: { fontFamily: fonts.mono } },
            input: { startAdornment: <InputAdornment position="start"><Search size={16} color={tokens.muted} /></InputAdornment> },
          }}
        />
        <Button data-testid="investigation-search-button" variant="contained" color="primary" sx={{ px: 4, flexShrink: 0 }} onClick={handleSearch}>
          Search
        </Button>
      </Card>

      <Grid container spacing={2.5} sx={{ mb: 2.5 }}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <Panel sx={{ height: '100%' }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2, mb: 2 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="caption" component="div">Account overview</Typography>
                <Typography data-testid="investigation-account-id" sx={{ ...monoText, fontWeight: 600, fontSize: '1.25rem', mt: 0.5, wordBreak: 'break-all' }}>
                  {account?.upi_id || account?.account_id || 'Unknown'}
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.75, flexWrap: 'wrap' }}>
                  <Typography data-testid="investigation-account-name" variant="body2" sx={{ color: 'text.secondary' }}>{account?.name || 'Account'}</Typography>
                  {risk?.tier === 'high' && <RiskChip testId="investigation-mule-chip" level="high" label="Potential Mule" />}
                </Box>
              </Box>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)' }, columnGap: 3 }}>
              <Fact label="Total Transactions" testId="investigation-stat-total-transactions" value={account?.stats?.total_tx || 0} />
              <Fact label="Unique Senders" testId="investigation-stat-unique-senders" value={account?.stats?.unique_senders || 0} />
              <Fact label="Unique Receivers" testId="investigation-stat-unique-receivers" value={account?.stats?.unique_receivers || 0} />
              <Fact label="First Seen" testId="investigation-stat-first-seen" value={account?.first_seen ? new Date(account.first_seen).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—'} />
              <Fact label="Total Inflow" testId="investigation-stat-total-inflow" mono value={`₹${parseFloat(account?.stats?.total_inflow || '0').toLocaleString()}`} />
              <Fact label="Total Outflow" testId="investigation-stat-total-outflow" mono value={`₹${parseFloat(account?.stats?.total_outflow || '0').toLocaleString()}`} />
            </Box>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, lg: 5 }}>
          <Panel title="Risk scores" description="0 to 100; the overall score blends the rule score and the model probability" sx={{ height: '100%' }}>
            {!risk ? (
              <Typography data-testid="investigation-not-scored" variant="body2" sx={{ color: 'text.secondary' }}>
                {account ? 'This account has not been scored yet.' : missing ? 'No such account in your organisation.' : 'Search for an account to see its scores.'}
              </Typography>
            ) : (
              <>
                <Box sx={{ display: 'flex', justifyContent: 'space-around', gap: 1, mb: 3 }}>
                  {([
                    ['Rule Score', scores.behavior],
                    ['Sender Count', scores.network],
                    ...(risk.ml_probability === null ? [] : [['Model Probability', scores.anomaly] as const]),
                  ] as const).map(([label, value]) => (
                    <Box key={label} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
                      <ScoreRing score={value} size={76} testId={`investigation-score-${label.toLowerCase().replace(/ /g, '-')}`} />
                      <Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 500 }}>{label}</Typography>
                    </Box>
                  ))}
                </Box>

                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2,
                    p: 2,
                    borderRadius: 1,
                    bgcolor: alpha(scoreColor(scores.overall), 0.06),
                    borderLeft: `3px solid ${scoreColor(scores.overall)}`,
                  }}
                >
                  <Typography
                    data-testid="investigation-overall-risk"
                    sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.75rem', color: scoreColor(scores.overall), fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
                  >
                    {scores.overall}/100
                  </Typography>
                  <Box>
                    <Typography variant="subtitle2" sx={{ color: scoreColor(scores.overall) }}>{verdict.title}</Typography>
                    <Typography variant="caption" component="div">{verdict.body}</Typography>
                  </Box>
                </Box>
              </>
            )}
          </Panel>
        </Grid>
      </Grid>

      {account?.account_id && <AccountTags key={account.account_id} accountId={account.account_id} />}

      <Card>
        <Tabs data-testid="investigation-tabs" value={tabIndex} onChange={(_, newValue) => setTabIndex(newValue)} sx={{ px: 3 }}>
          <Tab data-testid="investigation-tab-history" label="Transaction History" />
          <Tab data-testid="investigation-tab-graph" label="Network Graph" />
          <Tab data-testid="investigation-tab-explanation" label="Explanation" />
        </Tabs>

        {tabIndex === 0 && (
          <TableContainer>
            <Table data-testid="investigation-tx-table" sx={{ minWidth: 720 }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ pl: 3 }}>Txn ID</TableCell>
                  <TableCell>Date</TableCell>
                  <TableCell>Sender</TableCell>
                  <TableCell>Receiver</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell sx={{ pr: 3 }}>Amount band</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {transactions.map((row) => (
                  <TableRow hover key={row.id} data-testid={`investigation-tx-row-${row.id}`} sx={{ '&:last-child td': { border: 0 } }}>
                    <TableCell data-testid={`investigation-tx-id-${row.id}`} sx={{ ...monoText, pl: 3, fontSize: '0.8125rem' }}>{row.txId}</TableCell>
                    <TableCell sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{row.date}</TableCell>
                    <TableCell data-testid={`investigation-tx-sender-${row.id}`} sx={{ ...monoText, fontSize: '0.8125rem' }}>{row.sender}</TableCell>
                    <TableCell data-testid={`investigation-tx-receiver-${row.id}`} sx={{ ...monoText, fontSize: '0.8125rem' }}>{row.receiver}</TableCell>
                    <TableCell data-testid={`investigation-tx-amount-${row.id}`} align="right" sx={{ ...monoText, fontWeight: 600, whiteSpace: 'nowrap' }}>{row.amount}</TableCell>
                    <TableCell sx={{ pr: 3 }}>
                      <RiskChip testId={`investigation-tx-risk-${row.id}`} level={row.risk} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        {tabIndex === 1 && (
          <Box data-testid="investigation-graph" sx={{ height: 600, position: 'relative', m: 2.5, borderRadius: 1, border: `1px solid ${tokens.rule}`, bgcolor: tokens.white }}>
            {networkData.length > 0 ? (
              <PaymentGraph elements={networkData} qaKey="investigations" />
            ) : (
              <Box data-testid="investigation-graph-loading" sx={{ display: 'flex', flexDirection: 'column', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'text.secondary', gap: 1.5 }}>
                <Network size={40} style={{ opacity: 0.3 }} />
                <Typography variant="body2">No payment network to show.</Typography>
              </Box>
            )}
          </Box>
        )}

        {tabIndex === 2 && (
          <Box data-testid="investigation-explanation" sx={{ p: 2.5 }}>
            {account && <ModelExplanation accountId={account.account_id} />}
          </Box>
        )}
      </Card>
    </Box>
  );
};

export default AccountInvestigation;
