import React, { useState } from 'react';
import { Box, Card, CardContent, Typography, Switch, FormControlLabel, Divider, Button, useTheme } from '@mui/material';
import { Settings as SettingsIcon, Save } from 'lucide-react';

// Saved in this browser only; there is no settings API yet.
const STORAGE_KEY = 'mulegraph.settings';
type SettingsState = { hybridFusion: boolean; emailAlerts: boolean; autoAssignment: boolean };
const DEFAULTS: SettingsState = { hybridFusion: true, emailAlerts: true, autoAssignment: true };

const loadSettings = (): SettingsState => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
};

const Settings: React.FC = () => {
  const theme = useTheme();
  const [settings, setSettings] = useState<SettingsState>(loadSettings);
  const [saved, setSaved] = useState(false);
  const toggle = (key: keyof SettingsState) => (_: unknown, checked: boolean) => {
    setSettings((s) => ({ ...s, [key]: checked }));
    setSaved(false);
  };
  const handleSave = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    setSaved(true);
  };

  return (
    <Box>
      <Box sx={{ mb: 4 }}>
        <Typography data-testid="settings-heading" variant="h5" sx={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <SettingsIcon color={theme.palette.primary.main} /> System Settings
        </Typography>
      </Box>

      <Card sx={{ maxWidth: 800 }}>
        <CardContent sx={{ p: 4 }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 3 }}>Risk Engine Configuration</Typography>
          
          <FormControlLabel
            control={<Switch checked={settings.hybridFusion} onChange={toggle('hybridFusion')} color="primary" slotProps={{ input: { 'data-testid': 'settings-hybrid-fusion' } as React.InputHTMLAttributes<HTMLInputElement> }} />}
            label={<Typography sx={{ fontWeight: 500 }}>Enable Hybrid Fusion Model</Typography>}
            sx={{ mb: 2, display: 'block' }}
          />
          <Typography variant="body2" color="textSecondary" sx={{ ml: 4, mb: 4, maxWidth: 500 }}>
            When disabled, the system will fallback to the XGBoost tabular model instead of fusing GraphSAGE network scores.
          </Typography>

          <Divider sx={{ my: 4 }} />

          <Typography variant="h6" sx={{ fontWeight: 600, mb: 3 }}>Notification Preferences</Typography>

          <FormControlLabel
            control={<Switch checked={settings.emailAlerts} onChange={toggle('emailAlerts')} color="primary" slotProps={{ input: { 'data-testid': 'settings-email-alerts' } as React.InputHTMLAttributes<HTMLInputElement> }} />}
            label="Email alerts for Critical Risk incidents"
            sx={{ mb: 2, display: 'block' }}
          />
          <FormControlLabel
            control={<Switch checked={settings.autoAssignment} onChange={toggle('autoAssignment')} color="primary" slotProps={{ input: { 'data-testid': 'settings-auto-assignment' } as React.InputHTMLAttributes<HTMLInputElement> }} />}
            label="Automated analyst assignment for user reports"
            sx={{ mb: 4, display: 'block' }}
          />

          <Box sx={{ mt: 6, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 2 }}>
            {saved && <Typography data-testid="settings-saved" variant="body2" color="textSecondary">Saved</Typography>}
            <Button data-testid="settings-save" variant="contained" color="primary" startIcon={<Save size={18} />} onClick={handleSave}>
              Save Changes
            </Button>
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
};

export default Settings;
