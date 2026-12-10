import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { 
  Box, 
  Card, 
  CardContent, 
  Typography, 
  Chip,
  Divider,
  useTheme,
  TextField,
  InputAdornment
} from '@mui/material';
import { Clock, ArrowRight, Activity, Zap, TrendingUp, AlertTriangle, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { API_ORIGIN } from '../lib/api';


const TemporalTimeline: React.FC = () => {
  const theme = useTheme();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSearch = searchParams.get('account') || '1c6dcdcb';
  
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [targetAccount, setTargetAccount] = useState(initialSearch);
  const [timeline, setTimeline] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState({ avgHoldingTime: 'N/A', velocity: 'Normal', fanIn: 0, fanOut: 0, isBurst: false });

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
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTimeline(targetAccount);
  }, [targetAccount]);

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>Temporal Timeline</Typography>
        
        <TextField 
          size="small"
          placeholder="Search Account ID..."
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && setTargetAccount(searchInput)}
          slotProps={{ htmlInput: { 'data-testid': 'timeline-search' }, input: {
            startAdornment: <InputAdornment position="start"><Search size={16}/></InputAdornment>,
            sx: { borderRadius: 2, bgcolor: '#FFFFFF', width: 250 }
          } }}
        />
      </Box>

      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 3 }}>
        {/* Left Panel: Temporal Indicators */}
        <Box sx={{ flexBasis: { xs: '100%', md: '30%' }, maxWidth: { xs: '100%', md: '30%' } }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 3 }}>Temporal Indicators</Typography>
              
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
                <Box sx={{ p: 1.2, bgcolor: stats.isBurst ? 'rgba(224, 82, 82, 0.1)' : 'rgba(16, 185, 129, 0.1)', borderRadius: 2 }}>
                  <Zap size={20} color={stats.isBurst ? theme.palette.error.main : theme.palette.success.main} />
                </Box>
                <Box>
                  <Typography variant="body2" color="textSecondary">Transaction Velocity</Typography>
                  <Typography data-testid="timeline-stat-velocity" variant="subtitle1" sx={{ fontWeight: 700, color: stats.isBurst ? theme.palette.error.main : theme.palette.success.main }}>{stats.velocity}</Typography>
                </Box>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
                <Box sx={{ p: 1.2, bgcolor: stats.avgHoldingTime !== 'N/A' && parseFloat(stats.avgHoldingTime) < 10 ? 'rgba(217, 150, 33, 0.1)' : 'rgba(16, 185, 129, 0.1)', borderRadius: 2 }}>
                  <Clock size={20} color={stats.avgHoldingTime !== 'N/A' && parseFloat(stats.avgHoldingTime) < 10 ? theme.palette.warning.main : theme.palette.success.main} />
                </Box>
                <Box>
                  <Typography variant="body2" color="textSecondary">Avg Holding Time</Typography>
                  <Typography data-testid="timeline-stat-avg-holding-time" variant="subtitle1" sx={{ fontWeight: 700, color: stats.avgHoldingTime !== 'N/A' && parseFloat(stats.avgHoldingTime) < 10 ? theme.palette.warning.main : theme.palette.text.primary }}>{stats.avgHoldingTime}</Typography>
                </Box>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
                <Box sx={{ p: 1.2, bgcolor: 'rgba(7, 154, 154, 0.1)', borderRadius: 2 }}>
                  <Activity size={20} color={theme.palette.primary.main} />
                </Box>
                <Box>
                  <Typography variant="body2" color="textSecondary">Account Age</Typography>
                  <Typography data-testid="timeline-stat-account-age" variant="subtitle1" sx={{ fontWeight: 700 }}>14 Days</Typography>
                </Box>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
                <Box sx={{ p: 1.2, bgcolor: stats.fanIn > stats.fanOut * 2 ? 'rgba(224, 82, 82, 0.1)' : 'rgba(16, 185, 129, 0.1)', borderRadius: 2 }}>
                  <TrendingUp size={20} color={stats.fanIn > stats.fanOut * 2 ? theme.palette.error.main : theme.palette.success.main} />
                </Box>
                <Box>
                  <Typography variant="body2" color="textSecondary">Fan-in / Fan-out</Typography>
                  <Typography data-testid="timeline-stat-fan-in-out" variant="subtitle1" sx={{ fontWeight: 700, color: stats.fanIn > stats.fanOut * 2 ? theme.palette.error.main : theme.palette.success.main }}>
                    {stats.fanIn} In / {stats.fanOut} Out
                  </Typography>
                </Box>
              </Box>
              
              <Divider sx={{ my: 3 }} />
              
              <Typography data-testid="timeline-summary" variant="body2" sx={{ color: '#475569', lineHeight: 1.6 }}>
                {stats.isBurst 
                  ? "The account shows a classic rapid collection and immediate onward transfer pattern. Funds are held for a very short time before being forwarded, highly indicative of a layering mule account."
                  : "The account shows normal transaction patterns with standard holding periods."}
              </Typography>
            </CardContent>
          </Card>
        </Box>

        {/* Right Panel: Event Timeline */}
        <Box sx={{ flexBasis: { xs: '100%', md: '70%' }, maxWidth: { xs: '100%', md: '70%' } }}>
          <Card sx={{ minHeight: '600px' }}>
            <CardContent sx={{ p: 4 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 4 }}>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>Chronological Events</Typography>
                {stats.isBurst && <Chip data-testid="timeline-layering-chip" icon={<AlertTriangle size={14} />} label="Potential Layering Sequence Detected" color="error" size="small" sx={{ fontWeight: 600, pl: 0.5 }} />}
              </Box>

              <Box sx={{ position: 'relative' }}>
                {/* Vertical Line */}
                <Box sx={{ position: 'absolute', left: '104px', top: 0, bottom: 0, width: '2px', bgcolor: '#E2E8F0', zIndex: 0 }} />

                {loading ? (
                  <Typography data-testid="timeline-loading" align="center" sx={{ my: 4 }}>Loading timeline...</Typography>
                ) : timeline.length === 0 ? (
                  <Typography data-testid="timeline-empty" align="center" sx={{ my: 4 }}>No transactions found for this account.</Typography>
                ) : timeline.map((tx: any, index: number) => {
                  const isAnomaly = parseFloat(tx.amount) > 100000;
                  return (
                  <Box key={index} data-testid={`timeline-row-${tx.transaction_id}`} sx={{ display: 'flex', mb: 4, position: 'relative', zIndex: 1 }}>
                    {/* Time */}
                    <Box sx={{ width: '90px', pt: 1, textAlign: 'right', pr: 3 }}>
                      <Typography data-testid={`timeline-cell-time-${tx.transaction_id}`} variant="subtitle2" sx={{ fontWeight: 700, color: '#475569' }}>
                        {new Date(tx.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </Typography>
                    </Box>
                    
                    {/* Dot */}
                    <Box sx={{ 
                      width: '32px', 
                      display: 'flex', 
                      justifyContent: 'center',
                      position: 'relative',
                      ml: '-1px'
                    }}>
                      <Box sx={{ 
                        width: '12px', 
                        height: '12px', 
                        borderRadius: '50%', 
                        bgcolor: isAnomaly ? theme.palette.error.main : theme.palette.primary.main,
                        border: '2px solid white',
                        boxShadow: '0 0 0 1px #E2E8F0',
                        mt: 1.5
                      }} />
                    </Box>

                    {/* Content */}
                    <Box sx={{ flexGrow: 1, pl: 2 }}>
                      <Box sx={{ 
                        p: 2.5, 
                        bgcolor: isAnomaly ? 'rgba(224, 82, 82, 0.04)' : '#F8FAFC', 
                        borderRadius: 2,
                        border: '1px solid',
                        borderColor: isAnomaly ? 'rgba(224, 82, 82, 0.2)' : '#E2E8F0',
                        display: 'flex',
                        flexDirection: 'column'
                      }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 2 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                            <Typography data-testid={`timeline-cell-sender-${tx.transaction_id}`} variant="body2" sx={{ fontWeight: 600, color: '#0B1726' }}>{tx.sender_id}</Typography>
                            <ArrowRight size={16} color={theme.palette.text.secondary} />
                            <Typography data-testid={`timeline-cell-receiver-${tx.transaction_id}`} variant="body2" sx={{ fontWeight: 600, color: '#0B1726' }}>{tx.receiver_id}</Typography>
                          </Box>
                          <Typography data-testid={`timeline-cell-amount-${tx.transaction_id}`} variant="subtitle1" sx={{ fontWeight: 700, color: theme.palette.primary.main }}>
                            ₹{parseFloat(tx.amount).toLocaleString()}
                          </Typography>
                        </Box>
                        
                        {isAnomaly && (
                          <Box sx={{ mt: 1.5, display: 'flex', alignItems: 'center' }}>
                            <Chip data-testid={`timeline-cell-high-value-${tx.transaction_id}`} size="small" label="High Value Transfer" sx={{ bgcolor: 'rgba(224, 82, 82, 0.1)', color: '#E05252', fontWeight: 600, fontSize: '0.7rem', height: 22 }} />
                          </Box>
                        )}
                      </Box>
                    </Box>
                  </Box>
                )})}
              </Box>

            </CardContent>
          </Card>
        </Box>
      </Box>
    </Box>
  );
};

export default TemporalTimeline;
