import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Box, Grid, Typography, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Button, alpha } from '@mui/material';
import { Users, AlertTriangle, Network, Activity, Square } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { API_ORIGIN, connectSocket } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { SIMULATOR_USERS, hasRole } from '../lib/roles';
import { tokens, fonts, monoText } from '../theme';
import { PageHeader, Panel, Stat, RiskChip, Tag } from '../components/ui';
import { chart } from '../components/ui/chartTheme';

type Kpi = { title: string; value: string; hint: string; icon: React.ReactNode; tone?: 'seal' | 'ochre' };

// Same numbers the Android app shows, from /api/dashboard/stats. "—" means not loaded, or the
// graph database (Neo4j) is down; never a made-up figure.
const NONE = '—';
const count = (n: number | null | undefined) => (typeof n === 'number' ? n.toLocaleString('en-US') : NONE);

const kpiList = (v: { tx: string; accounts: string; risk: string; networks: string }): Kpi[] => [
  { title: 'Total Transactions', value: v.tx, hint: 'payments recorded', icon: <Activity size={16} /> },
  { title: 'Accounts Analyzed', value: v.accounts, hint: 'accounts in the network', icon: <Users size={16} /> },
  { title: 'Potential Risk Accounts', value: v.risk, hint: 'High suspect score', icon: <AlertTriangle size={16} />, tone: 'seal' },
  { title: 'Suspicious Networks', value: v.networks, hint: 'rings of 3+ suspects, last 7 days of payments', icon: <Network size={16} />, tone: 'ochre' },
];

const kpis = kpiList({ tx: NONE, accounts: NONE, risk: NONE, networks: NONE });

type TrendPoint = { name: string; payments: number };
type RiskSlice = { name: string; value: number; color: string };
type RecentTxn = { id: string; time: string; sender: string; receiver: string; amount: string; risk: string };

const weekLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const slug = (title: string) => title.toLowerCase().replace(/ /g, '-');

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const canSimulate = hasRole(useAuth().profile, SIMULATOR_USERS);

  const [liveKpis, setLiveKpis] = useState(kpis);
  const [liveTransactions, setLiveTransactions] = useState<RecentTxn[]>([]);
  const [liveTrendData, setLiveTrendData] = useState<TrendPoint[]>([]);
  const [liveRiskData, setLiveRiskData] = useState<RiskSlice[]>([]);
  const [liveAlerts, setLiveAlerts] = useState<{ title: string; desc: string; time: string; type: string }[]>([]);
  const [, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);

  // Live updates. The first load happens in the effect below.
  useEffect(() => {
    const socket = connectSocket();
    socket.on('new_transaction', (tx: any) => {
      const formattedTxn = {
        id: tx.transaction_id,
        time: new Date(tx.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        sender: tx.upi_id || tx.sender_id,
        receiver: tx.receiver_id,
        amount: `₹${parseFloat(tx.amount).toLocaleString()}`,
        risk: tx.risk_level || 'Pending',
      };

      setLiveTransactions((prev) => [formattedTxn, ...prev].slice(0, 10)); // Keep last 10
      setLiveKpis((prev) => {
        const newKpis = prev.map((kpi) => ({ ...kpi }));
        const currentVal = parseInt(newKpis[0].value.replace(/,/g, ''));
        if (!isNaN(currentVal)) {
          newKpis[0].value = (currentVal + 1).toLocaleString();
        }
        return newKpis;
      });

      // One more payment in the latest week
      setLiveTrendData((prev) => {
        if (prev.length === 0) return prev;
        const next = prev.map((item) => ({ ...item }));
        next[next.length - 1].payments += 1;
        return next;
      });

      // Update Alerts if high risk
      if (tx.risk_level === 'High' || tx.risk_level === 'Critical') {
        setLiveAlerts((prev) => {
          const newAlert = {
            title: 'High-risk payment',
            desc: `₹${parseFloat(tx.amount).toLocaleString()} • ${tx.sender_id || tx.upi_id}`,
            time: 'Just now',
            type: 'high',
          };
          // avoid exact duplicates back to back for realism
          if (prev.length > 0 && prev[0].desc === newAlert.desc) return prev;
          return [newAlert, ...prev].slice(0, 5);
        });
      }
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const toggleSimulation = async () => {
    try {
      if (simulating) {
        await axios.post(`${API_ORIGIN}/api/simulate/stop`, {}, { withCredentials: true });
      } else {
        await axios.post(`${API_ORIGIN}/api/simulate/start`, {}, { withCredentials: true });
      }
      setSimulating(!simulating);
    } catch (err) {
      console.error('Failed to toggle simulation', err);
    }
  };

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        // Independent calls: one failing (e.g. Neo4j down) must not blank the others.
        const get = (path: string) => axios.get(`${API_ORIGIN}/api${path}`, { withCredentials: true });
        const [statsRes, txnsRes, weeksRes, tiersRes] = await Promise.allSettled([
          get('/dashboard/stats'),
          get('/dashboard/recent-transactions'),
          get('/dashboard/weekly-volume'),
          get('/accounts/search?limit=1'),
        ]);

        if (statsRes.status === 'fulfilled') {
          const data = statsRes.value.data.kpis;
          setLiveKpis(
            kpiList({
              tx: count(data.totalTransactions),
              accounts: count(data.totalAccounts),
              risk: count(data.riskAccounts),
              networks: count(data.suspiciousNetworks),
            }),
          );
        }

        if (weeksRes.status === 'fulfilled') {
          setLiveTrendData(weeksRes.value.data.map((w: { week: string; count: number }) => ({ name: weekLabel(w.week), payments: w.count })));
        }

        if (tiersRes.status === 'fulfilled') {
          const c = tiersRes.value.data.counts ?? {};
          setLiveRiskData([
            { name: 'High Risk', value: c.high ?? 0, color: tokens.seal },
            { name: 'Medium Risk', value: c.medium ?? 0, color: tokens.ochre },
            { name: 'Low Risk', value: c.low ?? 0, color: tokens.verdigris },
          ]);
        }

        if (txnsRes.status !== 'fulfilled') return;

        const formattedTxns = txnsRes.value.data.map((tx: any) => ({
          id: tx.transaction_id,
          time: new Date(tx.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          sender: tx.upi_id || tx.sender_id,
          receiver: tx.receiver_id,
          amount: `₹${parseFloat(tx.amount).toLocaleString()}`,
          risk: parseFloat(tx.amount) > 100000 ? 'High' : parseFloat(tx.amount) > 50000 ? 'Medium' : 'Low',
        }));
        setLiveTransactions(formattedTxns);
      } catch (err) {
        console.error('Failed to fetch dashboard data', err);
      } finally {
        setLoading(false);
      }
    };
    fetchDashboardData();
  }, []);

  const riskTotal = liveRiskData.reduce((acc, curr) => acc + curr.value, 0) || 1;

  return (
    <Box>
      <PageHeader
        title="Overview"
        description="Payments coming in, accounts that look like mules, and alerts from the live stream."
        actions={canSimulate &&
          <Button
            data-testid="dashboard-simulation-toggle"
            variant={simulating ? 'outlined' : 'contained'}
            color={simulating ? 'error' : 'primary'}
            onClick={toggleSimulation}
            startIcon={simulating ? <Square size={14} /> : <Activity size={16} />}
          >
            {simulating ? 'Stop Live Simulation' : 'Start Live Simulation'}
          </Button>
        }
      />

      <Grid container spacing={2.5} sx={{ mb: 2.5 }}>
        {liveKpis.map((kpi) => {
          const id = `dashboard-kpi-${slug(kpi.title)}`;
          return (
            <Grid size={{ xs: 12, sm: 6, lg: 3 }} key={kpi.title}>
              <Stat
                testId={id}
                valueTestId={`${id}-value`}
                label={kpi.title}
                value={kpi.value}
                icon={kpi.icon}
                tone={kpi.tone}
                hint={<span data-testid={`${id}-trend`}>{kpi.hint}</span>}
              />
            </Grid>
          );
        })}
      </Grid>

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, lg: 8 }}>
          <Panel title="Transaction trend" description="Payments per week" sx={{ height: '100%' }}>
            <Box sx={{ height: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={liveTrendData} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid {...chart.grid} />
                  <XAxis dataKey="name" {...chart.axis} />
                  <YAxis {...chart.axis} />
                  <Tooltip {...chart.tooltip} />
                  <Line type="monotone" dataKey="payments" name="Payments" stroke={tokens.thread} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </Box>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, lg: 4 }}>
          <Panel title="Risk distribution" description="Share of analysed accounts in each tier" sx={{ height: '100%' }}>
            <Box sx={{ position: 'relative', height: 190 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={liveRiskData} innerRadius={62} outerRadius={80} paddingAngle={2} dataKey="value" stroke="none">
                    {liveRiskData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                <Typography sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}>
                  {liveKpis[1].value}
                </Typography>
                <Typography variant="caption">accounts</Typography>
              </Box>
            </Box>
            <Box sx={{ mt: 2, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              {liveRiskData.map((item) => (
                <Box key={item.name} sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                  <Box sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: item.color, flexShrink: 0 }} />
                  <Typography variant="body2" sx={{ flex: 1 }}>
                    {item.name}
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    {Math.round((item.value / riskTotal) * 100)}%
                  </Typography>
                </Box>
              ))}
            </Box>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, lg: 7 }}>
          <Panel
            flush
            title="Recent transactions"
            description="Payments as they arrive, each with the risk the scoring worker gave the riskier of its two accounts"
            actions={
              <Button data-testid="dashboard-view-all-transactions" size="small" onClick={() => navigate('/transactions')}>
                View all
              </Button>
            }
            sx={{ height: '100%' }}
          >
            <TableContainer>
              <Table size="small" data-testid="dashboard-recent-transactions-table">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ pl: 3 }}>Time</TableCell>
                    <TableCell>Sender</TableCell>
                    <TableCell>Receiver</TableCell>
                    <TableCell align="right">Amount</TableCell>
                    <TableCell sx={{ pr: 3 }}>Risk</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {liveTransactions.map((row) => (
                    <TableRow key={row.id} hover data-testid={`dashboard-tx-row-${row.id}`} sx={{ '&:last-child td': { border: 0 } }}>
                      <TableCell sx={{ pl: 3, color: 'text.secondary', whiteSpace: 'nowrap' }}>{row.time}</TableCell>
                      <TableCell data-testid={`dashboard-tx-sender-${row.id}`} sx={{ ...monoText, fontSize: '0.8125rem' }}>
                        {row.sender}
                      </TableCell>
                      <TableCell data-testid={`dashboard-tx-receiver-${row.id}`} sx={{ ...monoText, fontSize: '0.8125rem' }}>
                        {row.receiver}
                      </TableCell>
                      <TableCell data-testid={`dashboard-tx-amount-${row.id}`} align="right" sx={{ ...monoText, fontWeight: 600, whiteSpace: 'nowrap' }}>
                        {row.amount}
                      </TableCell>
                      <TableCell sx={{ pr: 3 }}>
                        {['High', 'Critical', 'Medium', 'Low'].includes(row.risk) ? (
                          <RiskChip testId={`dashboard-tx-risk-${row.id}`} level={row.risk} />
                        ) : (
                          <Tag testId={`dashboard-tx-risk-${row.id}`}>{row.risk}</Tag>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, lg: 5 }}>
          <Panel
            title="Realtime alerts"
            description="Payments the worker scored High as they arrived"
            actions={simulating ? <Tag tone="seal">Live</Tag> : undefined}
            sx={{ height: '100%' }}
          >
            <Box component="ul" data-testid="dashboard-alerts-list" sx={{ listStyle: 'none', p: 0, m: 0 }}>
              {liveAlerts.length === 0 && (
                <Box component="li" data-testid="dashboard-alerts-empty" sx={{ py: 5, textAlign: 'center' }}>
                  <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 300, mx: 'auto' }}>
                    Monitoring the live stream. High-risk payments will appear here.
                  </Typography>
                </Box>
              )}
              {liveAlerts.map((alert, idx) => (
                <Box
                  component="li"
                  key={idx}
                  data-testid={`dashboard-alert-${idx}`}
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: '3px 1fr auto',
                    columnGap: 1.75,
                    py: 1.5,
                    borderBottom: idx < liveAlerts.length - 1 ? `1px solid ${tokens.rule}` : 'none',
                  }}
                >
                  <Box sx={{ bgcolor: alert.title.startsWith('Very') ? tokens.seal : alpha(tokens.seal, 0.55), borderRadius: 2 }} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle2">{alert.title}</Typography>
                    <Typography variant="body2" sx={{ ...monoText, fontSize: '0.8125rem', color: 'text.secondary', mt: 0.25 }} noWrap>
                      {alert.desc}
                    </Typography>
                  </Box>
                  <Typography variant="caption" sx={{ whiteSpace: 'nowrap' }}>
                    {alert.time}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Panel>
        </Grid>
      </Grid>
    </Box>
  );
};

export default Dashboard;
