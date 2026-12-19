import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Grid, LinearProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material';
import { Cpu, Crosshair, Radar, Scale } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer } from 'recharts';
import { EmptyState, PageHeader, Panel, Stat } from '../components/ui';
import { chart } from '../components/ui/chartTheme';
import ModelOps from '../components/ModelOps';
import { API_ORIGIN } from '../lib/api';

type Row = { model: string } & Record<string, number | string | null>;
type Metrics = {
  model: string;
  cutoff: number;
  trained_at: string;
  train_accounts: number;
  train_mules: number;
  test_accounts: number;
  test_mules: number;
  test_metrics: Record<string, number>;
  comparison: Row[];
  split?: string; // set for a promoted model that was tested on later payments
};

const COLUMNS = ['Precision', 'Recall', 'F1', 'PR-AUC', 'ROC-AUC', 'ms per 1,000 accounts'];
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const num = (n: number) => n.toLocaleString('en-IN');

const Analytics: React.FC = () => {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    axios
      .get(`${API_ORIGIN}/api/model/metrics`, { withCredentials: true })
      .then((res) => { setMetrics(res.data); setFailed(false); })
      .catch(() => setFailed(true));
  }, [attempt]);

  // The "generator data only" rows are the same models on a subset of the test data.
  const compared = metrics?.comparison.filter((r) => !r.model.includes('generator data only')) ?? [];

  return (
    <Box>
      <PageHeader
        title="Model Analytics & Evaluation"
        titleTestId="analytics-heading"
        description="How the live model did on test accounts it never saw in training, next to the models it was compared with."
      />

      {failed ? (
        <Panel>
          <EmptyState
            testId="analytics-unavailable"
            icon={<Cpu size={36} />}
            title="The ML service isn't answering"
            body="Model results come from the ML service. Start it, then try again."
            action={<Button variant="outlined" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
          />
        </Panel>
      ) : !metrics ? (
        <LinearProgress aria-label="Loading model results" />
      ) : (
        <>
          <Alert data-testid="analytics-synthetic-note" severity="info" sx={{ mb: 2.5 }}>
            Trained and tested on synthetic, self-labelled data. These figures show that the pipeline works, not how it would do on real bank payments.
          </Alert>

          <Grid container spacing={2.5} sx={{ mb: 2.5 }}>
            <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
              <Stat label="Live model" value={metrics.model} valueTestId="analytics-model" icon={<Cpu size={16} />} hint={`Trained ${new Date(metrics.trained_at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}, cut-off ${metrics.cutoff}`} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
              <Stat label="Precision" value={pct(metrics.test_metrics.Precision)} valueTestId="analytics-precision" icon={<Crosshair size={16} />} hint="Of the accounts it flags, how many are mules" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
              <Stat label="Recall" value={pct(metrics.test_metrics.Recall)} valueTestId="analytics-recall" icon={<Radar size={16} />} hint="Of all mules, how many it flags" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
              <Stat label="PR-AUC" value={metrics.test_metrics['PR-AUC'].toFixed(3)} valueTestId="analytics-pr-auc" icon={<Scale size={16} />} hint={`${num(metrics.test_accounts)} test accounts, ${num(metrics.test_mules)} mules`} />
            </Grid>
          </Grid>

          <Grid container spacing={2.5}>
            <Grid size={{ xs: 12, lg: 6 }}>
              <Panel title="Model comparison" description={metrics.split ? 'Results of the training run on unseen worlds. The live model was tested on later payments instead.' : `Trained on ${num(metrics.train_accounts)} accounts (${num(metrics.train_mules)} mules), same test accounts for all`} sx={{ height: '100%' }}>
                <Box sx={{ width: '100%', height: 340 }}>
                  <ResponsiveContainer>
                    <BarChart data={compared} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barGap={2}>
                      <CartesianGrid {...chart.grid} />
                      <XAxis dataKey="model" {...chart.axis} interval={0} tick={{ ...chart.axis.tick, fontSize: 11 }} />
                      <YAxis {...chart.axis} domain={[0, 1]} />
                      <RechartsTooltip {...chart.tooltip} />
                      <Legend {...chart.legend} iconType="square" iconSize={10} />
                      {['Precision', 'Recall', 'F1'].map((key, i) => (
                        <Bar key={key} dataKey={key} fill={chart.series[i]} radius={[2, 2, 0, 0]} barSize={14} />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </Box>
              </Panel>
            </Grid>
            <Grid size={{ xs: 12, lg: 6 }}>
              <Panel flush title="All results" description="Test scores for each model; a dash means not measured" sx={{ height: '100%' }}>
                <TableContainer>
                  <Table size="small" data-testid="analytics-comparison-table">
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ pl: 3 }}>Model</TableCell>
                        {COLUMNS.map((c) => <TableCell key={c} align="right">{c}</TableCell>)}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {compared.map((r) => (
                        <TableRow key={r.model} sx={{ '&:last-child td': { border: 0 } }}>
                          <TableCell sx={{ pl: 3, fontWeight: !metrics.split && r.model === metrics.model ? 600 : 400 }}>{r.model}</TableCell>
                          {COLUMNS.map((c) => <TableCell key={c} align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{r[c] ?? '—'}</TableCell>)}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Panel>
            </Grid>
          </Grid>
        </>
      )}

      <ModelOps servedVersion={metrics ? `${metrics.model}@${metrics.trained_at}` : null} onPromoted={() => setAttempt((n) => n + 1)} />
    </Box>
  );
};

export default Analytics;
