import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { Panel, Tag } from './ui';
import { API_ORIGIN } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { ADMINS, hasRole } from '../lib/roles';

// The registry, drift and labels under Analytics (plan section 9.3). Only an Admin can change the live model.

type Scores = Record<string, number>;
type Version = {
  id: number; version: string; algorithm: string; trained_at: string; data_window: string;
  metrics: { by_time?: Scores; by_world?: Scores; recommended?: boolean };
  is_active: boolean; promotable: boolean; deactivated_at: string | null;
};
type Feature = { feature: string; psi: number; status: 'shifted' | 'watch' | 'stable' };
type Drift = { features: Feature[]; shifted: string[]; accounts: number; scored_at: string };
type Check = { checked_at: string; shifted: string[]; labelled_flagged: number; labelled_flagged_mules: number };
type Month = { month: string; label: string; n: number };

const get = (path: string) => axios.get(`${API_ORIGIN}/api/model${path}`, { withCredentials: true }).then((r) => r.data);
const day = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
const share = (n?: number) => (n == null ? '—' : `${(n * 100).toFixed(1)}%`);
const TONE = { shifted: 'thread', watch: 'ochre', stable: 'verdigris' } as const;
const LABELS = ['mule', 'victim', 'legit'] as const;
const numeric = { fontVariantNumeric: 'tabular-nums' } as const;

const ModelOps: React.FC<{ servedVersion: string | null; onPromoted: () => void }> = ({ servedVersion, onPromoted }) => {
  const isAdmin = hasRole(useAuth().profile, ADMINS);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [drift, setDrift] = useState<Drift | string | null>(null); // a string says why there is no report
  const [check, setCheck] = useState<Check | null>(null);
  const [months, setMonths] = useState<Month[]>([]);
  const [chosen, setChosen] = useState<Version | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadVersions = useCallback(() => {
    get('/versions').then(setVersions).catch(() => setError("Couldn't load the registered models."));
  }, []);
  useEffect(() => {
    loadVersions();
    get('/drift').then(setDrift).catch((e) => setDrift(e?.response?.data?.error ?? 'No drift report yet.'));
    get('/drift/last').then((d) => setCheck(d.check)).catch(() => {});
    get('/labels').then((d) => setMonths(d.by_month)).catch(() => {});
  }, [loadVersions]);

  const active = versions?.find((v) => v.is_active);
  // Rolling back means going to the model that was live most recently.
  const previous = versions?.filter((v) => v.deactivated_at).sort((a, b) => b.deactivated_at!.localeCompare(a.deactivated_at!))[0];

  const promote = async () => {
    setSaving(true);
    setError('');
    try {
      await axios.post(`${API_ORIGIN}/api/admin/models/${chosen!.id}/promote`, {}, { withCredentials: true });
      loadVersions();
      onPromoted();
    } catch (e: any) {
      setError(e?.response?.data?.error ?? "Couldn't change the live model. Try again.");
    } finally {
      setSaving(false);
      setChosen(null);
    }
  };

  const action = (v: Version) => {
    if (v.is_active) return <Tag tone="verdigris">Live</Tag>;
    if (!v.promotable) return <Typography variant="caption" color="text.secondary">No model file</Typography>;
    if (!isAdmin) return null;
    return (
      <Button size="small" variant="outlined" data-testid={`analytics-promote-${v.id}`} onClick={() => setChosen(v)}>
        {v.id === previous?.id ? 'Roll back to this' : 'Promote'}
      </Button>
    );
  };

  const byMonth = [...new Set(months.map((m) => m.month))];

  return (
    <Box sx={{ mt: 2.5, display: 'grid', gap: 2.5 }}>
      {error && <Alert severity="error" data-testid="analytics-model-error">{error}</Alert>}
      {active && servedVersion && active.version !== servedVersion && (
        <Alert severity="warning">The ML service is still serving {servedVersion}, not the registered live model.</Alert>
      )}

      <Panel flush title="Registered models" description="Every trained model and its held-out scores. Scores from different tests are not directly comparable.">
        {versions?.length === 0 ? (
          <Typography sx={{ px: 3, pb: 2 }} color="text.secondary">Nothing is registered yet. Run python register.py in the ml folder.</Typography>
        ) : (
          <TableContainer>
            <Table size="small" data-testid="analytics-registry-table">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ pl: 3 }}>Model</TableCell>
                  <TableCell>Tested on</TableCell>
                  <TableCell align="right">Precision</TableCell>
                  <TableCell align="right">Recall</TableCell>
                  <TableCell align="right">PR-AUC</TableCell>
                  <TableCell align="right" sx={{ pr: 3 }}>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {versions?.map((v) => {
                  const s = v.metrics.by_time ?? v.metrics.by_world;
                  return (
                    <TableRow key={v.id} data-testid={`analytics-version-${v.id}`} sx={{ '&:last-child td': { border: 0 } }}>
                      <TableCell sx={{ pl: 3 }}>
                        {v.algorithm}
                        <Typography variant="caption" component="div" color="text.secondary">
                          Trained {day(v.trained_at)}{v.metrics.recommended ? ', recommended by the comparison' : ''}
                        </Typography>
                      </TableCell>
                      <TableCell title={v.data_window}>{v.metrics.by_time ? 'Later payments' : 'Unseen worlds'}</TableCell>
                      <TableCell align="right" sx={numeric}>{share(s?.Precision)}</TableCell>
                      <TableCell align="right" sx={numeric}>{share(s?.Recall)}</TableCell>
                      <TableCell align="right" sx={numeric}>{s?.['PR-AUC']?.toFixed(3) ?? '—'}</TableCell>
                      <TableCell align="right" sx={{ pr: 3 }}>{action(v)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Panel>

      <Panel flush title="Data drift" description="How far the live accounts have moved from the training data (PSI). Above 0.2, check the model.">
        <Box data-testid="analytics-drift" sx={{ pb: 1 }}>
          {typeof drift === 'string' && <Typography sx={{ px: 3, pb: 1 }} color="text.secondary">{drift}</Typography>}
          {drift && typeof drift !== 'string' && (
            <>
              {drift.shifted.length > 0 && (
                <Alert severity="warning" sx={{ mx: 3, mb: 1.5 }}>{drift.shifted.length} of {drift.features.length} features have shifted.</Alert>
              )}
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ pl: 3 }}>Feature</TableCell>
                      <TableCell align="right">PSI</TableCell>
                      <TableCell align="right" sx={{ pr: 3 }}>State</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {drift.features.map((f) => (
                      <TableRow key={f.feature}>
                        <TableCell sx={{ pl: 3 }}>{f.feature.replaceAll('_', ' ')}</TableCell>
                        <TableCell align="right" sx={numeric}>{f.psi.toFixed(3)}</TableCell>
                        <TableCell align="right" sx={{ pr: 3 }}><Tag tone={TONE[f.status]}>{f.status}</Tag></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
          <Typography variant="body2" sx={{ px: 3, py: 1 }} data-testid="analytics-drift-check">
            {check
              ? `Last weekly check ${day(check.checked_at)}: ${check.shifted.length ? `${check.shifted.length} shifted` : 'nothing shifted'}. ` +
                (check.labelled_flagged
                  ? `${check.labelled_flagged_mules} of ${check.labelled_flagged} flagged accounts decided in the last 90 days were mules.`
                  : 'No flagged account was decided in the last 90 days.')
              : 'The weekly check has not run yet.'}
          </Typography>
        </Box>
      </Panel>

      {byMonth.length > 0 && (
        <Panel flush title="Investigator labels" description="Decisions recorded each month. The next training run learns from these.">
          <TableContainer>
            <Table size="small" data-testid="analytics-labels-table">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ pl: 3 }}>Month</TableCell>
                  {LABELS.map((l) => <TableCell key={l} align="right" sx={{ textTransform: 'capitalize' }}>{l}</TableCell>)}
                </TableRow>
              </TableHead>
              <TableBody>
                {byMonth.map((month) => (
                  <TableRow key={month} sx={{ '&:last-child td': { border: 0 } }}>
                    <TableCell sx={{ pl: 3 }}>{month}</TableCell>
                    {LABELS.map((l) => <TableCell key={l} align="right" sx={numeric}>{months.find((m) => m.month === month && m.label === l)?.n ?? 0}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Panel>
      )}

      <Dialog open={!!chosen} onClose={() => !saving && setChosen(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Change the live model?</DialogTitle>
        <DialogContent>
          {chosen?.algorithm} trained {chosen && day(chosen.trained_at)} will score payments from now on. You can roll back afterwards.
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setChosen(null)} disabled={saving}>Cancel</Button>
          <Button variant="contained" data-testid="analytics-promote-confirm" onClick={promote} disabled={saving}>Make live</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default ModelOps;
