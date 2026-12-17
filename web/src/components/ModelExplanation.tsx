import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Box, Button, LinearProgress, Typography } from '@mui/material';
import { CloudOff, Hourglass, SearchX } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { EmptyState, Panel, RiskChip } from './ui';
import { API_ORIGIN } from '../lib/api';

type Reason = { feature: string; importance: number; percentile: number };
type Analysis = { scored: boolean; risk_level?: string; overall_score?: number; model?: string; scored_at?: string; explanations: Reason[] };
type Result = { id: string; data: Analysis | null; missing?: boolean }; // data null: no such account, or the ML service did not answer

/** What the trained model thinks of one account, and how the account differs from the others. */
const ModelExplanation: React.FC<{ accountId: string }> = ({ accountId }) => {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    axios
      .get(`${API_ORIGIN}/api/analysis/${encodeURIComponent(accountId)}`, { withCredentials: true })
      .then((res) => { if (!stale) setResult({ id: accountId, data: res.data }); })
      .catch((err) => { if (!stale) setResult({ id: accountId, data: null, missing: err?.response?.status === 404 }); });
    return () => { stale = true; };
  }, [accountId, attempt]);

  if (!result || result.id !== accountId) return <Panel title="Model result"><LinearProgress aria-label="Loading the model result" /></Panel>;
  const a = result.data;
  if (result.missing) {
    return (
      <Panel title="Model result">
        <EmptyState testId="explanation-no-account" icon={<SearchX size={36} />} title="No such account" body="Your organisation has no payments for this account ID." />
      </Panel>
    );
  }
  if (!a) {
    return (
      <Panel title="Model result">
        <EmptyState
          testId="explanation-unavailable"
          icon={<CloudOff size={36} />}
          title="The scoring service isn't answering"
          body="It may still be starting up. The suspect score on the account page still works."
          action={<Button variant="outlined" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
        />
      </Panel>
    );
  }
  if (!a.scored) {
    return (
      <Panel title="Model result">
        <EmptyState
          testId="explanation-not-scored"
          icon={<Hourglass size={36} />}
          title="The model hasn't scored this account"
          body="It has no recorded payments, or it is newer than the last scoring run."
        />
      </Panel>
    );
  }

  const reasons = a.explanations ?? [];
  return (
    <Panel
      title={a.model}
      description={`Scored ${new Date(a.scored_at!).toLocaleString()}`}
      actions={
        <RiskChip
          testId="explanation-risk-chip"
          size="medium"
          level={a.risk_level}
          label={`${a.risk_level} Risk (${Math.round((a.overall_score ?? 0) * 100)}%)`}
        />
      }
      sx={{ height: '100%' }}
    >
      <Typography variant="subtitle2" sx={{ mb: 2 }}>What stands out compared with other accounts</Typography>
      {reasons.length === 0 && (
        <Typography data-testid="explanation-no-reasons" variant="body2" sx={{ color: 'text.secondary' }}>
          Nothing about this account stands out from most others.
        </Typography>
      )}
      {reasons.map((r, idx) => (
        <Box key={r.feature} data-testid={`explanation-feature-row-${idx}`} sx={{ mb: 2.25 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 0.75, gap: 2 }}>
            <Typography data-testid={`explanation-feature-name-${idx}`} variant="body2" sx={{ fontWeight: 600 }}>{r.feature}</Typography>
            <Typography data-testid={`explanation-feature-score-${idx}`} variant="body2" sx={{ ...monoText, fontWeight: 600 }}>+{r.importance.toFixed(2)}</Typography>
          </Box>
          <LinearProgress variant="determinate" value={Math.min(100, r.importance * 100)} aria-label={`${r.feature}: weight`} sx={{ height: 6 }} />
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>More unusual than {r.percentile}% of accounts</Typography>
        </Box>
      ))}
      <Typography variant="body2" sx={{ mt: 3, pt: 2, borderTop: `1px solid ${tokens.rule}`, color: 'text.secondary' }}>
        Weights combine how much the model relies on each feature overall with how unusual this account is. They are not exact
        contributions to this score. The suspect score on the account page blends this probability with rules, so the two can differ.
      </Typography>
    </Panel>
  );
};

export default ModelExplanation;
