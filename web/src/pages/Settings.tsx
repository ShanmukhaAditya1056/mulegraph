import React, { useState } from 'react';
import { Box, Typography, Switch, Button } from '@mui/material';
import { Save, Check } from 'lucide-react';
import { tokens } from '../theme';
import { PageHeader, Panel } from '../components/ui';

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

  // One labelled switch per row; the description says what changes when it's off.
  const row = (key: keyof SettingsState, testId: string, label: string, detail?: string) => (
    <Box component="label" sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 3, py: 2, borderBottom: `1px solid ${tokens.rule}`, cursor: 'pointer', '&:last-of-type': { borderBottom: 'none' } }}>
      <Box>
        <Typography sx={{ fontWeight: 500 }}>{label}</Typography>
        {detail && <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25, maxWidth: 520 }}>{detail}</Typography>}
      </Box>
      <Switch checked={settings[key]} onChange={toggle(key)} color="primary" slotProps={{ input: { 'data-testid': testId } as React.InputHTMLAttributes<HTMLInputElement> }} />
    </Box>
  );

  return (
    <Box sx={{ maxWidth: 820 }}>
      <PageHeader title="System Settings" titleTestId="settings-heading" description="Saved in this browser only." />

      <Panel title="Risk engine configuration" sx={{ mb: 2.5 }} bodySx={{ pt: 0.5 }}>
        {row('hybridFusion', 'settings-hybrid-fusion', 'Enable Hybrid Fusion Model', 'When disabled, the system will fallback to the XGBoost tabular model instead of fusing GraphSAGE network scores.')}
      </Panel>

      <Panel title="Notification preferences" bodySx={{ pt: 0.5 }}>
        {row('emailAlerts', 'settings-email-alerts', 'Email alerts for Critical Risk incidents')}
        {row('autoAssignment', 'settings-auto-assignment', 'Automated analyst assignment for user reports')}
      </Panel>

      <Box sx={{ mt: 3, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 2 }}>
        {saved && (
          <Typography data-testid="settings-saved" variant="body2" sx={{ color: tokens.verdigris, display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            <Check size={16} />Saved
          </Typography>
        )}
        <Button data-testid="settings-save" variant="contained" color="primary" startIcon={<Save size={16} />} onClick={handleSave}>
          Save Changes
        </Button>
      </Box>
    </Box>
  );
};

export default Settings;
