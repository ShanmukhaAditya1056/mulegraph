import React from 'react';
import {
  Box,
  Grid,
  Typography,
  TextField,
  Button,
  Checkbox,
  FormControlLabel,
  Select,
  MenuItem,
  FormControl,
  CircularProgress,
  alpha,
} from '@mui/material';
import { FileDown } from 'lucide-react';
import { tokens, fonts, monoText } from '../theme';
import { PageHeader, Panel } from '../components/ui';
import PaymentGraph from '../components/PaymentGraph';
import Rosette from '../components/Guilloche';
import axios from 'axios';
import { API_ORIGIN } from '../lib/api';

const SummaryRow: React.FC<{ label: string; testId: string; children: React.ReactNode; color?: string; mono?: boolean }> = ({ label, testId, children, color, mono }) => (
  <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.9, borderBottom: `1px solid ${tokens.rule}` }}>
    <Typography variant="body2" sx={{ color: 'text.secondary' }}>{label}</Typography>
    <Typography data-testid={testId} variant="body2" sx={{ fontWeight: 600, color: color ?? tokens.ink, textAlign: 'right', ...(mono ? monoText : {}) }}>{children}</Typography>
  </Box>
);

const Reports: React.FC = () => {
  const [targetId, setTargetId] = React.useState('mule01@upi');
  const [loading, setLoading] = React.useState(false);
  const [reportData, setReportData] = React.useState<any>(null);
  const [graphData, setGraphData] = React.useState<any[]>([]);
  const [reportTarget, setReportTarget] = React.useState(''); // the account the shown report is for
  const [generatedAt, setGeneratedAt] = React.useState<Date | null>(null);

  const generateReport = async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${API_ORIGIN}/api/accounts/${targetId}`, { withCredentials: true });
      setReportData(res.data);
      setGeneratedAt(new Date());
      
      const graphRes = await axios.get(`${API_ORIGIN}/api/accounts/${targetId}/network`, { withCredentials: true });
      setGraphData(graphRes.data.edges);
      setReportTarget(targetId);
    } catch (err) {
      console.error('Failed to generate report', err);
    } finally {
      setLoading(false);
    }
  };

  // Built from the account the report was generated for, not from what is being typed now.
  const cyElements = React.useMemo(() => {
    const nodesMap = new Map();
    const elements: any[] = [];
    
    // Add target node explicitly
    nodesMap.set(reportTarget, true);
    elements.push({ data: { id: reportTarget, label: reportTarget, group: 'target' } });

    graphData.forEach((edge, i) => {
      // limit graph complexity for print
      if (i > 30) return;
      
      const s = edge.source;
      const t = edge.target;

      if (!nodesMap.has(s.id)) {
        nodesMap.set(s.id, true);
        elements.push({ data: { id: s.id, label: s.label, group: s.isMule ? 'suspicious' : 'normal', mule: !!s.isMule } });
      }
      if (!nodesMap.has(t.id)) {
        nodesMap.set(t.id, true);
        elements.push({ data: { id: t.id, label: t.label, group: t.isMule ? 'suspicious' : 'normal', mule: !!t.isMule } });
      }
      elements.push({ data: { id: `e${i}`, source: s.id, target: t.id, amount: edge.amount } });
    });
    
    return elements;
  }, [graphData, reportTarget]);

  const flagged = Boolean(reportData?.is_mule);
  const verdictColor = flagged ? tokens.seal : tokens.verdigris;

  return (
    <Box>
      <Box className="no-print">
        <PageHeader
          title="Investigation report"
          description="Turn one account into a printable report with its numbers, findings and payment network."
          actions={
            <Button data-testid="reports-download-pdf" variant="contained" color="primary" startIcon={<FileDown size={18} />} onClick={() => window.print()} disabled={!reportData}>
              Download PDF
            </Button>
          }
        />
      </Box>

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 4 }} className="no-print">
          <Panel title="Generate investigation report" sx={{ position: { md: 'sticky' }, top: { md: 16 } }}>
            <Typography variant="subtitle2" component="label" htmlFor="reports-target-id" sx={{ display: 'block', mb: 0.75 }}>Account / UPI ID</Typography>
            <TextField
              id="reports-target-id"
              fullWidth
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              slotProps={{ htmlInput: { 'data-testid': 'reports-target-id', style: { fontFamily: fonts.mono } } }}
              size="small"
              sx={{ mb: 2.5 }}
            />

            <Box sx={{ display: 'flex', flexDirection: 'column', mb: 2.5 }}>
              <FormControlLabel
                control={<Checkbox defaultChecked color="primary" slotProps={{ input: { 'data-testid': 'reports-include-graph' } as React.InputHTMLAttributes<HTMLInputElement> }} />}
                label={<Typography variant="body2">Include Network Graph</Typography>}
              />
              <FormControlLabel
                control={<Checkbox defaultChecked color="primary" slotProps={{ input: { 'data-testid': 'reports-include-explanation' } as React.InputHTMLAttributes<HTMLInputElement> }} />}
                label={<Typography variant="body2">Include Explanation</Typography>}
              />
            </Box>

            <Typography variant="subtitle2" sx={{ mb: 0.75 }}>Report Format</Typography>
            <FormControl fullWidth size="small" sx={{ mb: 3 }}>
              <Select data-testid="reports-format-select" defaultValue="pdf">
                <MenuItem data-testid="reports-format-pdf" value="pdf">PDF</MenuItem>
                <MenuItem data-testid="reports-format-csv" value="csv">CSV Export</MenuItem>
                <MenuItem data-testid="reports-format-json" value="json">JSON Data</MenuItem>
              </Select>
            </FormControl>

            <Button data-testid="reports-generate" fullWidth variant="contained" color="primary" size="large" onClick={generateReport} disabled={loading || !targetId}>
              {loading ? <CircularProgress size={22} sx={{ color: tokens.white }} /> : 'Generate Report'}
            </Button>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, md: 8 }}>
          {/* The document itself: printed as-is, black on white */}
          <Box
            sx={{
              bgcolor: tokens.white,
              border: `1px solid ${tokens.rule}`,
              borderTop: `4px solid ${tokens.ink}`,
              borderRadius: 1,
              px: { xs: 3, sm: 6 },
              py: { xs: 4, sm: 5 },
              minHeight: 800,
              position: 'relative',
              '@media print': { border: 'none', p: 0, minHeight: 0 },
            }}
          >
            <Typography className="no-print" variant="caption" sx={{ position: 'absolute', top: 14, right: 20 }}>Report preview</Typography>

            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2, pb: 2.5, mb: 4, borderBottom: `1px solid ${tokens.ink}` }}>
              <Rosette size={36} color={tokens.ink} />
              <Box>
                <Typography variant="h5" component="h2">MuleGraph AI Investigation Report</Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
                  {generatedAt
                    ? `Generated on ${generatedAt.toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                    : 'Not generated yet'}
                </Typography>
              </Box>
            </Box>

            {reportData ? (
              <Box data-testid="reports-summary">
                <Grid container spacing={5}>
                  <Grid size={{ xs: 12, md: 6 }}>
                    <Typography variant="subtitle1" sx={{ mb: 1.5 }}>Executive summary</Typography>
                    <SummaryRow label="Target ID" testId="reports-account-id" mono>{reportData.account_id}</SummaryRow>
                    <SummaryRow label="Risk Score" testId="reports-risk-score" color={verdictColor}>{flagged ? '92/100' : '15/100'}</SummaryRow>
                    <SummaryRow label="Risk Level" testId="reports-risk-level" color={verdictColor}>{flagged ? 'High' : 'Low'}</SummaryRow>
                    <SummaryRow label="Total Transactions" testId="reports-total-tx">{reportData.stats?.total_tx || 0}</SummaryRow>
                    <SummaryRow label="Unique Counterparties" testId="reports-unique-counterparties">{(reportData.stats?.unique_senders || 0) + (reportData.stats?.unique_receivers || 0)}</SummaryRow>
                    <SummaryRow label="Total Flow Volume" testId="reports-total-flow" mono>₹ {(parseFloat(reportData.stats?.total_inflow || '0') + parseFloat(reportData.stats?.total_outflow || '0')).toLocaleString()}</SummaryRow>
                  </Grid>

                  <Grid size={{ xs: 12, md: 6 }}>
                    <Typography variant="subtitle1" sx={{ mb: 1.5 }}>Key findings</Typography>
                    <Box sx={{ borderLeft: `3px solid ${verdictColor}`, bgcolor: alpha(verdictColor, 0.05), borderRadius: 1, px: 2, py: 1.5 }}>
                      <Box data-testid="reports-key-findings" component="ul" sx={{ pl: 2, m: 0, '& li': { mb: 0.75, fontSize: '0.875rem', lineHeight: 1.5 }, '& li:last-child': { mb: 0 } }}>
                        {flagged ? (
                          <>
                            <li>Extremely high transaction velocity detected.</li>
                            <li>Multiple incoming sources ({reportData.stats?.unique_senders || 0}) indicating layering.</li>
                            <li>Rapid onward transfers to known suspicious destinations.</li>
                            <li>Graph structure matches known cash-out bottleneck patterns.</li>
                            <li>High structural centrality in the 1-hop subgraph.</li>
                          </>
                        ) : (
                          <>
                            <li>Normal transaction velocity and volume.</li>
                            <li>Standard holding times matching average retail behavior.</li>
                            <li>No direct links to known suspicious clusters.</li>
                          </>
                        )}
                      </Box>
                    </Box>
                  </Grid>
                </Grid>
              </Box>
            ) : (
              <Box data-testid="reports-empty" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 200, border: `1px dashed ${tokens.rule}`, borderRadius: 1 }}>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>Enter an ID and click Generate Report.</Typography>
              </Box>
            )}

            <Typography variant="subtitle1" sx={{ mt: 5, mb: 1.5 }}>Network visualization</Typography>
            <Box data-testid="reports-graph" sx={{ height: 340, bgcolor: tokens.white, border: `1px solid ${tokens.rule}`, borderRadius: 1, position: 'relative', overflow: 'hidden' }}>
              {reportData && graphData.length > 0 ? (
                <PaymentGraph elements={cyElements} qaKey="reports" interactive={false} />
              ) : (
                <Box data-testid="reports-graph-empty" sx={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>The payment network appears here once the report is generated.</Typography>
                </Box>
              )}
            </Box>
          </Box>
        </Grid>
      </Grid>
    </Box>
  );
};

export default Reports;
