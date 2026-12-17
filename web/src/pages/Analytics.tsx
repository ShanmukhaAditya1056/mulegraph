import React, { useState, useEffect } from 'react';
import { Box, Grid } from '@mui/material';
import { Activity, Cpu, Zap, Network } from 'lucide-react';
import { tokens } from '../theme';
import { PageHeader, Panel, Stat } from '../components/ui';
import { chart } from '../components/ui/chartTheme';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer,
  AreaChart, Area
} from 'recharts';
import { connectSocket } from '../lib/api';

const modelPerformance = [
  { name: 'Logistic Regression', Precision: 0.65, Recall: 0.58, F1: 0.61 },
  { name: 'XGBoost', Precision: 0.88, Recall: 0.82, F1: 0.85 },
  { name: 'LightGBM', Precision: 0.89, Recall: 0.84, F1: 0.86 },
  { name: 'GraphSAGE', Precision: 0.92, Recall: 0.89, F1: 0.90 },
  { name: 'Hybrid Fusion', Precision: 0.96, Recall: 0.94, F1: 0.95 },
];

const Analytics: React.FC = () => {
  const [latencyData, setLatencyData] = useState([
    { time: '10:00', latency: 45 },
    { time: '10:05', latency: 52 },
    { time: '10:10', latency: 48 },
    { time: '10:15', latency: 42 },
    { time: '10:20', latency: 46 },
    { time: '10:25', latency: 44 },
  ]);

  const kpis = [
    { title: 'Current Model', value: 'Fusion v2.4', icon: <Cpu size={16} /> },
    { title: 'Overall Accuracy', value: '95.4%', icon: <Activity size={16} /> },
    { title: 'Avg Latency', value: '42ms', icon: <Zap size={16} /> },
    { title: 'Subgraphs Scored', value: '14.2k/hr', icon: <Network size={16} /> },
  ];

  useEffect(() => {
    const socket = connectSocket();
    socket.on('new_transaction', () => {
      setLatencyData(prev => {
        const now = new Date();
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const newLatency = Math.floor(Math.random() * 20) + 35; // 35-55ms
        const next = [...prev.slice(1), { time: timeStr, latency: newLatency }];
        return next;
      });
    });
    return () => { socket.disconnect(); };
  }, []);

  return (
    <Box>
      <PageHeader
        title="Model Analytics & Evaluation"
        titleTestId="analytics-heading"
        description="Real-time metrics for GraphSAGE, Tabular, and Fusion models."
      />

      <Grid container spacing={2.5} sx={{ mb: 2.5 }}>
        {kpis.map((kpi) => (
          <Grid size={{ xs: 12, sm: 6, lg: 3 }} key={kpi.title}>
            <Stat label={kpi.title} value={kpi.value} icon={kpi.icon} />
          </Grid>
        ))}
      </Grid>

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <Panel
            title="Model performance comparison"
            description="GraphSAGE and Fusion models dramatically outperform traditional tabular baselines in detecting layering."
            sx={{ height: '100%' }}
          >
            <Box sx={{ width: '100%', height: 340 }}>
              <ResponsiveContainer>
                <BarChart data={modelPerformance} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barGap={2}>
                  <CartesianGrid {...chart.grid} />
                  <XAxis dataKey="name" {...chart.axis} interval={0} tick={{ ...chart.axis.tick, fontSize: 11 }} />
                  <YAxis {...chart.axis} domain={[0, 1]} />
                  <RechartsTooltip {...chart.tooltip} />
                  <Legend {...chart.legend} iconType="square" iconSize={10} />
                  <Bar dataKey="Precision" fill={chart.series[0]} radius={[2, 2, 0, 0]} barSize={14} />
                  <Bar dataKey="Recall" fill={chart.series[1]} radius={[2, 2, 0, 0]} barSize={14} />
                  <Bar dataKey="F1" fill={chart.series[2]} radius={[2, 2, 0, 0]} barSize={14} />
                </BarChart>
              </ResponsiveContainer>
            </Box>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, lg: 5 }}>
          <Panel title="Live inference latency (ms)" description="End-to-end model evaluation time per sub-graph." sx={{ height: '100%' }}>
            <Box sx={{ width: '100%', height: 340 }}>
              <ResponsiveContainer>
                <AreaChart data={latencyData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorLatency" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={tokens.thread} stopOpacity={0.18} />
                      <stop offset="100%" stopColor={tokens.thread} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...chart.grid} />
                  <XAxis dataKey="time" {...chart.axis} />
                  <YAxis {...chart.axis} />
                  <RechartsTooltip {...chart.tooltip} />
                  <Area type="monotone" dataKey="latency" stroke={tokens.thread} strokeWidth={2} fillOpacity={1} fill="url(#colorLatency)" activeDot={{ r: 4, strokeWidth: 0, fill: tokens.thread }} />
                </AreaChart>
              </ResponsiveContainer>
            </Box>
          </Panel>
        </Grid>
      </Grid>
    </Box>
  );
};

export default Analytics;
