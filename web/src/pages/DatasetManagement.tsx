import React, { useState } from 'react';
import { Box, Typography, Button, Snackbar, Alert, Grid, alpha } from '@mui/material';
import { UploadCloud, Play, StopCircle } from 'lucide-react';
import { tokens } from '../theme';
import { PageHeader, Panel, Tag } from '../components/ui';
import axios from 'axios';
import { API_ORIGIN } from '../lib/api';

const DatasetManagement: React.FC = () => {
  const [simulating, setSimulating] = useState(false);
  const [toast, setToast] = useState('');

  const toggleSimulation = async (start: boolean) => {
    try {
      if (start) {
        await axios.post(`${API_ORIGIN}/api/simulate/start`, {}, { withCredentials: true });
        setSimulating(true);
        setToast('Live fraud simulation started. Check the Dashboard!');
      } else {
        await axios.post(`${API_ORIGIN}/api/simulate/stop`, {}, { withCredentials: true });
        setSimulating(false);
        setToast('Live fraud simulation stopped.');
      }
    } catch (err) {
      console.error('Failed to toggle simulation', err);
      setToast('Failed to connect to API.');
    }
  };

  return (
    <Box>
      <PageHeader title="Dataset management" description="Manage synthetic UPI datasets and Live Simulation modes." />

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Panel title="Upload synthetic data" sx={{ height: '100%' }}>
            <Box sx={{ border: `1px dashed ${tokens.edge}`, borderRadius: 1, bgcolor: tokens.paper, p: 4, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5 }}>
              <UploadCloud size={32} color={tokens.muted} />
              <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 360 }}>
                Upload CSV datasets containing synthetic UPI transactions for model retraining or baseline testing.
              </Typography>
              <Button data-testid="dataset-select-file" variant="outlined" sx={{ mt: 1 }}>Select File</Button>
            </Box>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, md: 6 }}>
          <Panel
            sx={{ height: '100%', borderColor: simulating ? tokens.seal : tokens.rule, boxShadow: simulating ? `inset 3px 0 0 ${tokens.seal}` : 'none' }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 1 }}>
              <Typography data-testid="dataset-simulation-title" variant="h6" component="h2" sx={{ color: simulating ? tokens.seal : tokens.ink }}>
                Live Simulation Mode {simulating && '(ACTIVE)'}
              </Typography>
              {simulating && <Tag tone="seal">Streaming</Tag>}
            </Box>
            <Typography variant="body2" sx={{ color: 'text.secondary', mb: 3 }}>
              Inject synthetic task-scam and investment-scam flows into the transaction stream to demonstrate real-time graph updating.
            </Typography>

            <Box sx={{ display: 'flex', gap: 1.5, pt: 2.5, borderTop: `1px solid ${tokens.rule}` }}>
              <Button
                data-testid="dataset-start-simulation"
                variant="contained"
                color="error"
                fullWidth
                startIcon={<Play size={16} />}
                onClick={() => toggleSimulation(true)}
                disabled={simulating}
                sx={{ '&.Mui-disabled': { bgcolor: alpha(tokens.seal, 0.25), color: tokens.white } }}
              >
                Start Fraud Simulation
              </Button>
              <Button
                data-testid="dataset-stop-simulation"
                variant="outlined"
                fullWidth
                startIcon={<StopCircle size={16} />}
                onClick={() => toggleSimulation(false)}
                disabled={!simulating}
              >
                Stop Stream
              </Button>
            </Box>
          </Panel>
        </Grid>
      </Grid>

      <Snackbar
        data-testid="dataset-snackbar"
        open={!!toast}
        autoHideDuration={4000}
        onClose={() => setToast('')}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Alert data-testid="dataset-snackbar-message" onClose={() => setToast('')} severity={simulating ? "error" : "success"} sx={{ width: '100%' }}>
          {toast}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default DatasetManagement;
