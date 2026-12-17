import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
  Box,
  Grid,
  Typography,
  TextField,
  InputAdornment,
  alpha,
} from '@mui/material';
import { Clock, ArrowRight, Activity, Zap, TrendingUp, AlertTriangle, Search, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { tokens, fonts, monoText } from '../theme';
import { PageHeader, Panel, RiskChip, Tag } from '../components/ui';
import { useSearchParams } from 'react-router-dom';
import { API_ORIGIN } from '../lib/api';


const NO_STATS = { avgHoldingTime: 'N/A', velocity: 'Normal', fanIn: 0, fanOut: 0, isBurst: false };

const TemporalTimeline: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSearch = searchParams.get('account') ?? '';
  
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [targetAccount, setTargetAccount] = useState(initialSearch);
  const [timeline, setTimeline] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState(NO_STATS);

  const fetchTimeline = async (accountId: string) => {
    if (!accountId) return;
    setLoading(true);
    try {
      const res = await axios.get(`${API_ORIGIN}/api/accounts/${accountId}/timeline`, { withCredentials: true });
      const data = res.data.timeline;
      setTimeline(data);

      // Simple heuristic calculations
      let fanIn = 0, fanOut = 0;
      let totalHoldingMs = 0;
      let holdPairs = 0;
      let lastIn: Date | null = null;
      let burstCount = 0;

      data.forEach((tx: any) => {
        const d = new Date(tx.timestamp);
        if (tx.receiver_id === accountId) {
          fanIn++;
          lastIn = d;
        } else {
          fanOut++;
          if (lastIn) {
            totalHoldingMs += (d.getTime() - lastIn.getTime());
            holdPairs++;
            if ((d.getTime() - lastIn.getTime()) < 5 * 60 * 1000) burstCount++; // < 5 mins
            lastIn = null;
          }
        }
      });

      const avgHold = holdPairs > 0 ? (totalHoldingMs / holdPairs / 60000).toFixed(1) + ' mins' : 'N/A';
      const isBurst = burstCount > 2;

      setStats({
        avgHoldingTime: avgHold,
        velocity: isBurst ? 'Extremely High (Burst)' : (fanIn + fanOut > 10 ? 'High' : 'Normal'),
        fanIn,
        fanOut,
        isBurst
      });
      
      setSearchParams({ account: accountId });
    } catch (error) {
      console.error(error);
      // Unknown, or another organisation's account: never leave the previous account's payments under this name.
      setTimeline([]);
      setStats(NO_STATS);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTimeline(targetAccount);
  }, [targetAccount]);

  const shortHold = stats.avgHoldingTime !== 'N/A' && parseFloat(stats.avgHoldingTime) < 10;
  const fanInHeavy = stats.fanIn > stats.fanOut * 2;
  const indicators: { label: string; value: React.ReactNode; testId: string; icon: React.ReactNode; tone?: 'seal' | 'ochre' }[] = [
    { label: 'Transaction Velocity', value: stats.velocity, testId: 'timeline-stat-velocity', icon: <Zap size={16} />, tone: stats.isBurst ? 'seal' : undefined },
    { label: 'Avg Holding Time', value: stats.avgHoldingTime, testId: 'timeline-stat-avg-holding-time', icon: <Clock size={16} />, tone: shortHold ? 'ochre' : undefined },
    { label: 'First Seen', value: timeline.length ? new Date(timeline[0].timestamp).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—', testId: 'timeline-stat-first-seen', icon: <Activity size={16} /> },
    { label: 'Fan-in / Fan-out', value: `${stats.fanIn} In / ${stats.fanOut} Out`, testId: 'timeline-stat-fan-in-out', icon: <TrendingUp size={16} />, tone: fanInHeavy ? 'seal' : undefined },
  ];

  return (
    <Box>
      <PageHeader
        title="Temporal timeline"
        description="Every payment in and out of one account, in order. Mules receive and forward money within minutes."
        actions={
          <TextField
            size="small"
            placeholder="Search Account ID..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setTargetAccount(searchInput)}
            sx={{ width: { xs: '100%', sm: 260 } }}
            slotProps={{ htmlInput: { 'data-testid': 'timeline-search', style: { fontFamily: fonts.mono } }, input: {
              startAdornment: <InputAdornment position="start"><Search size={16} color={tokens.muted} /></InputAdornment>,
            } }}
          />
        }
      />

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Panel title="Temporal indicators" sx={{ position: { md: 'sticky' }, top: { md: 16 } }}>
            <Box sx={{ display: 'flex', flexDirection: 'column' }}>
              {indicators.map((ind) => (
                <Box key={ind.label} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.5, borderBottom: `1px solid ${tokens.rule}` }}>
                  <Box sx={{ display: 'flex', color: ind.tone ? tokens[ind.tone] : tokens.muted }}>{ind.icon}</Box>
                  <Typography variant="body2" sx={{ color: 'text.secondary', flex: 1 }}>{ind.label}</Typography>
                  <Typography data-testid={ind.testId} variant="subtitle2" sx={{ color: ind.tone ? tokens[ind.tone] : tokens.ink, textAlign: 'right' }}>
                    {ind.value}
                  </Typography>
                </Box>
              ))}
            </Box>
            <Typography data-testid="timeline-summary" variant="body2" sx={{ color: 'text.secondary', mt: 2.5 }}>
              {stats.isBurst
                ? "The account shows a rapid collection and immediate onward transfer pattern. Funds are held for a very short time before being forwarded, which is typical of a layering mule account."
                : timeline.length > 0 && 'No rapid collect-and-forward pattern in these payments.'}
            </Typography>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, md: 8 }}>
          <Panel
            title="Chronological events"
            description={targetAccount && <>Payments for <Box component="span" sx={{ ...monoText, color: tokens.ink }}>{targetAccount}</Box>, oldest first</>}
            actions={stats.isBurst ? (
              <Box data-testid="timeline-layering-chip" component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1, height: 26, borderRadius: 1, bgcolor: tokens.seal, color: tokens.white, fontSize: '0.75rem', fontWeight: 600 }}>
                <AlertTriangle size={13} />
                Potential Layering Sequence Detected
              </Box>
            ) : undefined}
            sx={{ minHeight: 600 }}
          >
            {loading ? (
              <Typography data-testid="timeline-loading" align="center" sx={{ my: 6, color: 'text.secondary' }}>Loading timeline...</Typography>
            ) : timeline.length === 0 ? (
              <Typography data-testid="timeline-empty" align="center" sx={{ my: 6, color: 'text.secondary' }}>{targetAccount ? 'No transactions found for this account.' : 'Enter an account ID to see its payments.'}</Typography>
            ) : (
              <Box component="ol" sx={{ listStyle: 'none', p: 0, m: 0, position: 'relative' }}>
                {/* The rail */}
                <Box aria-hidden sx={{ position: 'absolute', left: 87, top: 8, bottom: 8, width: '1px', bgcolor: tokens.rule }} />
                {timeline.map((tx: any, index: number) => {
                  const isAnomaly = parseFloat(tx.amount) > 100000;
                  const incoming = tx.receiver_id === targetAccount;
                  const when = new Date(tx.timestamp);
                  return (
                    <Box component="li" key={index} data-testid={`timeline-row-${tx.transaction_id}`} sx={{ display: 'grid', gridTemplateColumns: '72px 32px 1fr', columnGap: 0, mb: 1.5, position: 'relative' }}>
                      <Box sx={{ textAlign: 'right', pr: 1.5, pt: 1.25 }}>
                        <Typography data-testid={`timeline-cell-time-${tx.transaction_id}`} sx={{ ...monoText, fontSize: '0.8125rem', fontWeight: 600 }}>
                          {when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </Typography>
                        <Typography variant="caption" component="div">{when.toLocaleDateString([], { day: 'numeric', month: 'short' })}</Typography>
                      </Box>
                      <Box sx={{ display: 'flex', justifyContent: 'center', pt: 1.5 }}>
                        <Box
                          aria-hidden
                          sx={{
                            width: 11,
                            height: 11,
                            borderRadius: '50%',
                            bgcolor: isAnomaly ? tokens.seal : incoming ? tokens.sheet : tokens.ink,
                            border: `2px solid ${isAnomaly ? tokens.seal : tokens.ink}`,
                            boxShadow: `0 0 0 3px ${tokens.sheet}`,
                            zIndex: 1,
                          }}
                        />
                      </Box>
                      <Box
                        sx={{
                          p: 1.75,
                          borderRadius: 1,
                          border: `1px solid ${isAnomaly ? alpha(tokens.seal, 0.35) : tokens.rule}`,
                          bgcolor: isAnomaly ? alpha(tokens.seal, 0.04) : tokens.white,
                        }}
                      >
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, flexWrap: 'wrap' }}>
                            <Tag tone={incoming ? 'thread' : 'ink'}>
                              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                {incoming ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}
                                {incoming ? 'In' : 'Out'}
                              </Box>
                            </Tag>
                            <Typography data-testid={`timeline-cell-sender-${tx.transaction_id}`} sx={{ ...monoText, fontSize: '0.8125rem', fontWeight: tx.sender_id === targetAccount ? 600 : 400 }}>{tx.sender_id}</Typography>
                            <ArrowRight size={14} color={tokens.muted} />
                            <Typography data-testid={`timeline-cell-receiver-${tx.transaction_id}`} sx={{ ...monoText, fontSize: '0.8125rem', fontWeight: incoming ? 600 : 400 }}>{tx.receiver_id}</Typography>
                          </Box>
                          <Typography data-testid={`timeline-cell-amount-${tx.transaction_id}`} sx={{ ...monoText, fontWeight: 600, fontSize: '0.9375rem', color: isAnomaly ? tokens.seal : tokens.ink }}>
                            ₹{parseFloat(tx.amount).toLocaleString()}
                          </Typography>
                        </Box>

                        {isAnomaly && (
                          <Box sx={{ mt: 1.25 }}>
                            <RiskChip testId={`timeline-cell-high-value-${tx.transaction_id}`} level="high" label="High Value Transfer" />
                          </Box>
                        )}
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            )}
          </Panel>
        </Grid>
      </Grid>
    </Box>
  );
};

export default TemporalTimeline;
