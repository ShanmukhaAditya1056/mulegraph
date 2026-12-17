import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import type { Core } from 'cytoscape';
import {
  Box, Grid, Card, Typography, TextField, Button, Divider, IconButton,
  Tabs, Tab, Table, TableBody, TableCell, TableContainer, TableRow, InputAdornment, Tooltip as MuiTooltip, alpha,
} from '@mui/material';
import { Users, Repeat, AlertTriangle, Search, Maximize, Minimize, RotateCcw, Download, Plus, Minus, X, Activity } from 'lucide-react';
import { PieChart, Pie, Cell, BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip } from 'recharts';
import { useNavigate } from 'react-router-dom';
import { API_ORIGIN } from '../lib/api';
import { tokens, fonts, monoText, scoreColor } from '../theme';
import { PageHeader, Panel, Stat, RiskChip, ScoreRing, EmptyState } from '../components/ui';
import { chart, nodeColors } from '../components/ui/chartTheme';
import PaymentGraph from '../components/PaymentGraph';
import { parseAmount } from '../components/paymentGraphData';

// The searched account, known mules, and everyone they paid or were paid by.
const COLORS: Record<string, string> = {
  target: nodeColors.focus,
  suspicious: nodeColors.mule,
  connected: nodeColors.normal,
};
const GROUP_NAMES: Record<string, string> = { target: 'Searched account', suspicious: 'Known mule', connected: 'Counterparty' };

const tierLabel = (score: number) => (score >= 70 ? 'High Risk' : score >= 40 ? 'Medium Risk' : 'Low Risk');

const DetailRow: React.FC<{ label: string; value: React.ReactNode; testId: string; mono?: boolean }> = ({ label, value, testId, mono }) => (
  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 2, py: 1 }}>
    <Typography variant="body2" sx={{ color: 'text.secondary' }}>{label}</Typography>
    <Typography data-testid={testId} variant="body2" sx={{ fontWeight: 600, textAlign: 'right', ...(mono ? monoText : {}) }}>
      {value}
    </Typography>
  </Box>
);

const NetworkGraph: React.FC = () => {
  const navigate = useNavigate();
  const cyRef = useRef<Core | null>(null);
  const [searchQuery, setSearchQuery] = useState('1c6dcdcb');
  const [networkData, setNetworkData] = useState<any[]>([]);
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [expanded, setExpanded] = useState(false);

  const fetchGraph = async (queryId: string) => {
    if (!queryId) return;
    setLoading(true);
    try {
      const netRes = await axios.get(`${API_ORIGIN}/api/accounts/${queryId}/network`, { withCredentials: true });
      const elements: any[] = [];
      const nodes = new Set();
      if (netRes.data.edges) {
         netRes.data.edges.forEach((edge: any) => {
            const getGroup = (n: any) => n.id === queryId ? 'target' : (n.isMule ? 'suspicious' : 'connected');

            if (!nodes.has(edge.source.id)) {
                elements.push({ data: { id: edge.source.id, label: edge.source.label, group: getGroup(edge.source), mule: !!edge.source.isMule }});
                nodes.add(edge.source.id);
            }
            if (!nodes.has(edge.target.id)) {
                elements.push({ data: { id: edge.target.id, label: edge.target.label, group: getGroup(edge.target), mule: !!edge.target.isMule }});
                nodes.add(edge.target.id);
            }
            elements.push({ data: { source: edge.source.id, target: edge.target.id, amount: edge.amount }});
         });
      }
      setNetworkData(elements);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGraph(searchQuery);
  }, []);

  // Resize the canvas when the graph area grows or shrinks
  useEffect(() => {
    const cy = cyRef.current;
    if (cy) setTimeout(() => { cy.resize(); cy.fit(undefined, 40); }, 0);
  }, [expanded]);

  const zoomBy = (factor: number) => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.zoom({ level: cy.zoom() * factor, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
  };
  const fit = () => cyRef.current?.fit(undefined, 40);
  const exportPng = () => {
    const cy = cyRef.current;
    if (!cy) return;
    const a = document.createElement('a');
    a.href = cy.png({ full: true, scale: 2, bg: tokens.white });
    a.download = `mulegraph-network-${searchQuery}.png`;
    a.click();
  };

  // Everything below describes the graph currently drawn.
  const graphNodes = networkData.filter((e) => e.data.id !== undefined);
  const graphEdges = networkData.filter((e) => e.data.source !== undefined);
  const graphAmount = graphEdges.reduce((sum, e) => sum + parseAmount(e.data.amount), 0);
  const groupOf = Object.fromEntries(graphNodes.map((n) => [n.data.id, n.data.group]));
  const suspiciousCount = graphNodes.filter((e) => e.data.group === 'suspicious').length;

  const kpiData = [
    { title: 'Total Nodes', value: String(graphNodes.length), icon: <Users size={16} /> },
    { title: 'Total Transactions', value: String(graphEdges.length), icon: <Repeat size={16} /> },
    { title: 'Suspicious Accounts', value: String(suspiciousCount), icon: <AlertTriangle size={16} />, tone: suspiciousCount > 0 ? ('seal' as const) : undefined },
    { title: 'Total Amount (INR)', value: `₹ ${graphAmount.toLocaleString('en-IN')}`, icon: <Activity size={16} /> },
  ];

  const mix = (['target', 'suspicious', 'connected'] as const)
    .map((g) => ({ name: GROUP_NAMES[g], value: graphNodes.filter((n) => n.data.group === g).length, color: COLORS[g] }))
    .filter((d) => d.value > 0);

  const largest = [...graphEdges]
    .sort((a, b) => parseAmount(b.data.amount) - parseAmount(a.data.amount))
    .slice(0, 10)
    .map((e) => ({ name: `${e.data.source} → ${e.data.target}`, value: parseAmount(e.data.amount), mule: groupOf[e.data.source] === 'suspicious' || groupOf[e.data.target] === 'suspicious' }));

  const muleFlows = graphEdges
    .filter((e) => groupOf[e.data.source] === 'suspicious' || groupOf[e.data.target] === 'suspicious')
    .slice(0, 8);

  const risk = selectedNode?.risk;
  const nodeScore = risk ? Math.round(Number(risk.score)) : selectedNode?.is_mule ? 82 : 12;
  const reasons: string[] = Array.isArray(risk?.reasons) ? risk.reasons : [];
  const graphHeight = expanded ? 860 : 640;

  const toolButton = (testId: string, label: string, icon: React.ReactNode, onClick?: () => void) => (
    <MuiTooltip title={label} placement="left">
      <IconButton data-testid={testId} aria-label={label} size="small" onClick={onClick}>{icon}</IconButton>
    </MuiTooltip>
  );

  return (
    <Box>
      <PageHeader
        title="Network graph explorer"
        description="Visualize transaction relationships, identify suspicious clusters and track fund flows across accounts."
      />

      <Grid container spacing={2.5} sx={{ mb: 2.5 }}>
        {kpiData.map((kpi) => (
          <Grid size={{ xs: 12, sm: 6, lg: 3 }} key={kpi.title}>
            <Stat
              label={kpi.title}
              value={kpi.value}
              icon={kpi.icon}
              tone={kpi.tone}
              valueTestId={`networks-kpi-${kpi.title.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-+$/, '')}-value`}
            />
          </Grid>
        ))}
      </Grid>

      <Grid container spacing={2.5} sx={{ mb: 2.5 }}>
        <Grid size={{ xs: 12, lg: 8 }}>
          <Card sx={{ height: graphHeight, display: 'flex', flexDirection: 'column' }}>
            <Box sx={{ px: 2.5, py: 2, display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', borderBottom: `1px solid ${tokens.rule}` }}>
              <TextField
                size="small"
                placeholder="Account ID, then Enter"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchGraph(searchQuery)}
                sx={{ width: 240 }}
                slotProps={{
                  htmlInput: { 'data-testid': 'networks-search', style: { fontFamily: fonts.mono } },
                  input: { startAdornment: <InputAdornment position="start"><Search size={16} color={tokens.muted} /></InputAdornment> },
                }}
              />
              <Box sx={{ flexGrow: 1 }} />
              <Button data-testid="networks-expand" startIcon={expanded ? <Minimize size={15} /> : <Maximize size={15} />} variant="outlined" size="small" onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Shrink' : 'Expand'}
              </Button>
              <Button data-testid="networks-reset" startIcon={<RotateCcw size={15} />} variant="outlined" size="small" onClick={fit}>Reset</Button>
              <Button data-testid="networks-export" startIcon={<Download size={15} />} variant="contained" size="small" onClick={exportPng}>Export</Button>
            </Box>

            <Box data-testid="networks-graph" sx={{ flexGrow: 1, position: 'relative', bgcolor: tokens.white }}>
              <Box sx={{ position: 'absolute', right: 12, top: 12, zIndex: 10, display: 'flex', flexDirection: 'column', bgcolor: tokens.sheet, border: `1px solid ${tokens.rule}`, borderRadius: 1 }}>
                {toolButton('networks-zoom-in', 'Zoom in', <Plus size={16} />, () => zoomBy(1.25))}
                <Divider />
                {toolButton('networks-zoom-out', 'Zoom out', <Minus size={16} />, () => zoomBy(0.8))}
                <Divider />
                {toolButton('networks-zoom-fit', 'Fit to view', <Maximize size={16} />, fit)}
                <Divider />
                {toolButton('networks-zoom-search', 'Search another account', <Search size={16} />, () => document.querySelector<HTMLInputElement>('[data-testid="networks-search"]')?.focus())}
              </Box>

              {loading ? (
                <Box data-testid="networks-graph-loading" sx={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>Loading graph...</Typography>
                </Box>
              ) : networkData.length > 0 ? (
                <PaymentGraph
                  elements={networkData}
                  qaKey="networks"
                  onReady={(cy) => { cyRef.current = cy; }}
                  onNodeTap={async (id) => {
                    try {
                      const accRes = await axios.get(`${API_ORIGIN}/api/accounts/${id}`, { withCredentials: true });
                      setSelectedNode(accRes.data);
                      setActiveTab(0);
                    } catch (err) {
                      console.error(err);
                    }
                  }}
                />
              ) : (
                <Box data-testid="networks-graph-empty" sx={{ height: '100%', display: 'grid', placeItems: 'center' }}>
                  <EmptyState
                    icon={<Activity size={36} />}
                    title="No graph yet"
                    body="Search for an account to render the network graph."
                  />
                </Box>
              )}
            </Box>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, lg: 4 }}>
          <Card sx={{ height: graphHeight, display: 'flex', flexDirection: 'column' }}>
            <Box sx={{ px: 2.5, py: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: `1px solid ${tokens.rule}` }}>
              <Typography variant="h6" component="h2" sx={{ fontSize: '1rem' }}>Node details</Typography>
              <IconButton data-testid="networks-node-close" aria-label="Close node details" size="small" onClick={() => setSelectedNode(null)}><X size={16} /></IconButton>
            </Box>

            {selectedNode ? (
              <Box data-testid="networks-node-details" sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
                <Box sx={{ px: 2.5, pt: 2.5, pb: 2, display: 'flex', gap: 2, alignItems: 'center' }}>
                  <ScoreRing score={nodeScore} size={72} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography data-testid="networks-node-title" sx={{ ...monoText, fontWeight: 600, fontSize: '1.0625rem', wordBreak: 'break-all' }}>
                      {selectedNode.account_id || selectedNode.id}
                    </Typography>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mt: 0.75, flexWrap: 'wrap' }}>
                      <Typography data-testid="networks-node-risk-score" variant="body2" sx={{ fontWeight: 700, color: scoreColor(nodeScore) }}>
                        {nodeScore}/100
                      </Typography>
                      <RiskChip testId="networks-node-risk-chip" level={tierLabel(nodeScore)} label={tierLabel(nodeScore)} />
                      {selectedNode.is_mule && <RiskChip testId="networks-node-target-chip" level="mule" label="Target Account" />}
                    </Box>
                  </Box>
                </Box>

                <Tabs data-testid="networks-node-tabs" value={activeTab} onChange={(_e, v) => setActiveTab(v)} sx={{ px: 2.5 }}>
                  <Tab data-testid="networks-node-tab-overview" label="Overview" />
                  <Tab data-testid="networks-node-tab-transactions" label="Transactions" />
                  <Tab data-testid="networks-node-tab-connections" label="Connections" />
                </Tabs>

                <Box sx={{ px: 2.5, py: 2, flexGrow: 1, overflowY: 'auto' }}>
                  {reasons.length > 0 && (
                    <Box sx={{ mb: 2, p: 1.5, borderRadius: 1, bgcolor: alpha(scoreColor(nodeScore), 0.06), borderLeft: `3px solid ${scoreColor(nodeScore)}` }}>
                      <Typography variant="caption" component="div" sx={{ mb: 0.5 }}>Why it scored this way</Typography>
                      {reasons.slice(0, 3).map((r) => (
                        <Typography key={r} variant="body2" sx={{ fontWeight: 500 }}>{r}</Typography>
                      ))}
                    </Box>
                  )}
                  <DetailRow label="Account ID" testId="networks-node-account-id" mono value={selectedNode.account_id || selectedNode.id} />
                  <DetailRow label="UPI ID" testId="networks-node-upi-id" mono value={selectedNode.upi_id || 'N/A'} />
                  <DetailRow label="Account Type" testId="networks-node-account-type" value="Individual" />
                  <DetailRow label="First Seen" testId="networks-node-first-seen" value="12 Sep 2024" />
                  <Divider sx={{ my: 1 }} />
                  <DetailRow label="Total Transactions" testId="networks-node-total-transactions" value={selectedNode.stats?.total_tx || 0} />
                  <DetailRow label="Total Received" testId="networks-node-total-received" mono value={`₹ ${(parseFloat(selectedNode.stats?.total_inflow || '0')).toLocaleString()}`} />
                  <DetailRow label="Total Sent" testId="networks-node-total-sent" mono value={`₹ ${(parseFloat(selectedNode.stats?.total_outflow || '0')).toLocaleString()}`} />
                  <DetailRow label="Current Balance" testId="networks-node-current-balance" mono value="₹ 16,820" />
                </Box>

                <Box sx={{ p: 2, display: 'flex', gap: 1.5, borderTop: `1px solid ${tokens.rule}` }}>
                  <Button data-testid="networks-view-full-details" variant="outlined" fullWidth onClick={() => navigate(`/investigations/${selectedNode.account_id || selectedNode.id}`)}>View Full Details</Button>
                  <Button data-testid="networks-investigate" variant="contained" fullWidth onClick={() => navigate(`/investigations/${selectedNode.account_id || selectedNode.id}`)}>Investigate</Button>
                </Box>
              </Box>
            ) : (
              <Box data-testid="networks-node-empty" sx={{ flexGrow: 1, display: 'grid', placeItems: 'center' }}>
                <EmptyState title="No account selected" body="Click on a node in the graph to view details." />
              </Box>
            )}
          </Card>
        </Grid>
      </Grid>

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Panel title="Who is in this graph" description="Accounts by role" sx={{ height: '100%' }}>
            {mix.length === 0 ? (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>Load a graph to see its accounts.</Typography>
            ) : (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5 }}>
                <Box sx={{ width: 120, height: 120, position: 'relative', flexShrink: 0 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={mix} innerRadius={42} outerRadius={56} paddingAngle={2} dataKey="value" stroke="none">
                        {mix.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                    <Typography sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.25rem', lineHeight: 1 }}>{graphNodes.length}</Typography>
                    <Typography variant="caption">accounts</Typography>
                  </Box>
                </Box>
                <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {mix.map((d) => (
                    <Box key={d.name} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Box sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: d.color }} />
                      <Typography variant="body2" sx={{ flex: 1 }}>{d.name}</Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{d.value}</Typography>
                    </Box>
                  ))}
                </Box>
              </Box>
            )}
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, md: 8, lg: 5 }}>
          <Panel title="Largest payments" description="Top ten in this graph; red ones touch a known mule" sx={{ height: '100%' }}>
            <Box sx={{ height: 200 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={largest} margin={{ top: 4, right: 0, left: -12, bottom: 0 }}>
                  <XAxis dataKey="name" hide />
                  <YAxis {...chart.axis} tickFormatter={(v) => `₹${Number(v) >= 1000 ? `${Math.round(Number(v) / 1000)}k` : v}`} />
                  <Tooltip {...chart.tooltip} formatter={(v) => [`₹${Number(v).toLocaleString('en-IN')}`, 'Amount']} />
                  <Bar dataKey="value" radius={[2, 2, 0, 0]}>
                    {largest.map((d) => <Cell key={d.name} fill={d.mule ? tokens.seal : tokens.thread} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </Box>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, lg: 3 }}>
          <Panel flush title="Payments touching mules" sx={{ height: '100%' }}>
            {muleFlows.length === 0 ? (
              <Typography variant="body2" sx={{ color: 'text.secondary', p: 2.5 }}>None in this graph.</Typography>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableBody>
                    {muleFlows.map((e, i) => (
                      <TableRow key={`${e.data.source}-${e.data.target}-${i}`} sx={{ '&:last-child td': { border: 0 } }}>
                        <TableCell sx={{ ...monoText, fontSize: '0.75rem', pl: 2.5 }}>
                          {e.data.source} → {e.data.target}
                        </TableCell>
                        <TableCell align="right" sx={{ ...monoText, fontSize: '0.75rem', fontWeight: 600, pr: 2.5, whiteSpace: 'nowrap' }}>
                          ₹{parseAmount(e.data.amount).toLocaleString('en-IN')}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Panel>
        </Grid>
      </Grid>
    </Box>
  );
};

export default NetworkGraph;
