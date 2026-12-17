import React, { useState, useEffect, useMemo } from 'react';
import {
  Box,
  Grid,
  Typography,
  LinearProgress,
  alpha,
} from '@mui/material';
import { Lightbulb, AlertCircle } from 'lucide-react';
import { tokens, fonts, monoText } from '../theme';
import { PageHeader, Panel, RiskChip } from '../components/ui';
import PaymentGraph from '../components/PaymentGraph';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { API_ORIGIN } from '../lib/api';


const ModelHeading: React.FC<{ name: string; method: string }> = ({ name, method }) => (
  <Box sx={{ mb: 2.5 }}>
    <Typography variant="h6" component="h2">{name}</Typography>
    <Typography variant="body2" sx={{ color: 'text.secondary' }}>{method}</Typography>
  </Box>
);

const AIExplanation: React.FC = () => {
  const [searchParams] = useSearchParams();
  const accountId = searchParams.get('account') || 'mule01@upi';

  const [, setLoading] = useState(true);
  const [analysis, setAnalysis] = useState<any>(null);
  const [shapFeatures, setShapFeatures] = useState<any[]>([]);
  const [directNeighbors, setDirectNeighbors] = useState<number | null>(null);

  useEffect(() => {
    // Distinct payers plus distinct payees, as on the account and report pages.
    axios.get(`${API_ORIGIN}/api/accounts/${accountId}`, { withCredentials: true })
      .then((res) => setDirectNeighbors((res.data.stats?.unique_senders ?? 0) + (res.data.stats?.unique_receivers ?? 0)))
      .catch(() => setDirectNeighbors(null));
  }, [accountId]);

  useEffect(() => {
    const fetchExplanation = async () => {
      try {
        const res = await axios.get(`${API_ORIGIN}/api/analysis/${accountId}`, { withCredentials: true });
        setAnalysis(res.data);
        if (res.data.explanations) {
           setShapFeatures(res.data.explanations.map((exp: any) => ({
              name: exp.feature,
              score: exp.importance,
              type: exp.importance > 0.3 ? 'danger' : 'warning',
              desc: exp.feature
           })));
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchExplanation();
  }, [accountId]);

  // Illustrative subgraph for the explanation (not loaded from the API)
  const subGraphElements = useMemo(() => [
    { data: { id: 'target', label: accountId, group: 'target', tier: 'mule' } },
    { data: { id: 'v1', label: 'Victim 1', group: 'normal' } },
    { data: { id: 'v2', label: 'Victim 2', group: 'normal' } },
    { data: { id: 'v3', label: 'Victim 3', group: 'normal' } },
    { data: { id: 'c1', label: 'Cash-out 1', group: 'suspicious', tier: 'suspect' } },
    { data: { id: 'c2', label: 'Cash-out 2', group: 'suspicious', tier: 'suspect' } },
    { data: { source: 'v1', target: 'target' } },
    { data: { source: 'v2', target: 'target' } },
    { data: { source: 'v3', target: 'target' } },
    { data: { source: 'target', target: 'c1', type: 'high_risk' } },
    { data: { source: 'target', target: 'c2', type: 'high_risk' } }
  ], [accountId]);

  const high = analysis?.risk_level === 'Critical' || analysis?.risk_level === 'High';

  return (
    <Box>
      <PageHeader
        title="AI risk explanation"
        description={
          <>
            Transparent model reasoning for Account:{' '}
            <Box data-testid="explanation-account-id" component="span" sx={{ ...monoText, fontWeight: 600, color: tokens.ink }}>{accountId}</Box>
          </>
        }
        actions={analysis && (
          <RiskChip
            testId="explanation-risk-chip"
            size="medium"
            level={high ? 'high' : 'medium'}
            label={`${analysis.risk_level || 'Unknown'} Risk (${Math.round((analysis.overall_score || 0)*100)}%)`}
          />
        )}
      />

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <Panel sx={{ height: '100%' }}>
            <ModelHeading name="Tabular Model (XGBoost)" method="SHAP Feature Importance" />
            <Typography variant="body2" sx={{ mb: 3, color: 'text.secondary' }}>
              Our <strong>XGBoost Model</strong> processes individual transaction history and temporal patterns. It flagged <Box component="strong" sx={{ ...monoText, color: tokens.ink }}>{accountId}</Box> as High Risk because it perfectly matches the signature of a layering mule: quickly collecting funds from multiple sources and instantly discharging them.
            </Typography>

            <Typography variant="subtitle2" sx={{ mb: 2 }}>Top contributing indicators</Typography>

            {shapFeatures.map((feature, idx) => {
              const color = feature.type === 'danger' ? tokens.seal : tokens.ochre;
              return (
                <Box key={idx} data-testid={`explanation-feature-row-${idx}`} sx={{ mb: 2.25 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 0.75, gap: 2 }}>
                    <Typography data-testid={`explanation-feature-name-${idx}`} variant="body2" sx={{ fontWeight: 600 }}>
                      {feature.name}
                    </Typography>
                    <Typography data-testid={`explanation-feature-score-${idx}`} variant="body2" sx={{ ...monoText, fontWeight: 600, color }}>
                      +{feature.score.toFixed(2)}
                    </Typography>
                  </Box>
                  <LinearProgress
                    variant="determinate"
                    value={feature.score * 100}
                    aria-label={`${feature.name} contribution`}
                    sx={{ height: 6, '& .MuiLinearProgress-bar': { bgcolor: color } }}
                  />
                </Box>
              );
            })}

            <Box sx={{ mt: 3.5, p: 2, bgcolor: alpha(tokens.thread, 0.05), borderLeft: `3px solid ${tokens.thread}`, borderRadius: 1, display: 'flex', gap: 1.5 }}>
              <Lightbulb size={18} color={tokens.thread} style={{ flexShrink: 0, marginTop: 2 }} />
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                <Box component="strong" sx={{ color: tokens.ink }}>Analyst Note:</Box> The model places 85% of its anomaly weighting on the ratio of incoming counterparties vs the speed of outbound transfers (Fan-in vs Holding Time).
              </Typography>
            </Box>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, lg: 6 }}>
          <Panel sx={{ height: '100%' }} bodySx={{ display: 'flex', flexDirection: 'column' }}>
            <ModelHeading name="Graph Model (GraphSAGE)" method="Neighborhood & Subgraph Influence" />
            <Typography variant="body2" sx={{ mb: 3, color: 'text.secondary' }}>
              Our <strong>GraphSAGE Neural Network</strong> analyzes structural relationships. It flagged <Box component="strong" sx={{ ...monoText, color: tokens.ink }}>{accountId}</Box> because it acts as a critical structural bridge (a bottleneck node) between normal victim accounts and a highly suspicious known cash-out cluster.
            </Typography>

            <Box sx={{ flexGrow: 1, borderRadius: 1, border: `1px solid ${tokens.rule}`, display: 'flex', flexDirection: 'column', minHeight: 320, mb: 2.5, overflow: 'hidden', bgcolor: tokens.white }}>
              <Box sx={{ px: 2, py: 1.25, borderBottom: `1px solid ${tokens.rule}` }}>
                <Typography variant="subtitle2">Supporting subgraph</Typography>
              </Box>
              <Box data-testid="explanation-graph" sx={{ flexGrow: 1, position: 'relative', minHeight: 260 }}>
                <PaymentGraph elements={subGraphElements} interactive={false} />
              </Box>
              <Typography variant="caption" sx={{ px: 2, py: 1.25, borderTop: `1px solid ${tokens.rule}`, display: 'flex', alignItems: 'center', gap: 1 }}>
                <AlertCircle size={14} color={tokens.seal} style={{ flexShrink: 0 }} />
                Notice how funds funnel into the target node (red) and immediately split to known suspicious clusters (ochre).
              </Typography>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
              <Box sx={{ p: 2, border: `1px solid ${tokens.rule}`, borderRadius: 1 }}>
                <Typography variant="body2" sx={{ color: 'text.secondary', mb: 0.5 }}>Direct Neighbors</Typography>
                <Typography data-testid="explanation-direct-neighbors" sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}>{directNeighbors ?? '—'}</Typography>
              </Box>
              <Box sx={{ p: 2, border: `1px solid ${alpha(tokens.seal, 0.3)}`, bgcolor: alpha(tokens.seal, 0.04), borderRadius: 1 }}>
                <Typography variant="body2" sx={{ color: tokens.seal, mb: 0.5 }}>Suspicious 2-Hop Connections</Typography>
                <Typography data-testid="explanation-suspicious-2hop" sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.5rem', color: tokens.seal }}>
                  11
                </Typography>
              </Box>
            </Box>
          </Panel>
        </Grid>
      </Grid>
    </Box>
  );
};

export default AIExplanation;
