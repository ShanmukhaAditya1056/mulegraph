import { createTheme, alpha } from '@mui/material/styles';

/**
 * "Security print": the look of banknote and cheque printing, the craft built to stop forgery.
 * Ink on security paper, one ultramarine thread for everything you can act on, and a red seal
 * kept for accounts that look like mules. Pages read colours from here, never as hex literals.
 */
export const tokens = {
  ink: '#16241F', // intaglio ink: text, sidebar, dark panels
  muted: '#5B6560', // secondary text (5.9:1 on sheet)
  paper: '#EEF1EC', // security paper: app background
  sheet: '#FBFCFA', // panels and tables
  rule: '#D3DAD1', // hairlines
  thread: '#3346D3', // the one interactive accent
  seal: '#C4372B', // suspected mule / high risk only
  ochre: '#93590C', // medium risk
  verdigris: '#3E7559', // low risk, verified, success
  white: '#FFFFFF', // graph canvases, inputs
  edge: '#9AA49F', // graph edges between ordinary accounts
  // Variants for text and lines on the ink background
  threadOnInk: '#9AA6FF',
  sealOnInk: '#EE7A6E',
  paperOnInk: 'rgba(238, 241, 236, 0.66)',
  ruleOnInk: 'rgba(238, 241, 236, 0.14)',
} as const;

export const fonts = {
  display: '"Schibsted Grotesk", "IBM Plex Sans", system-ui, sans-serif',
  body: '"IBM Plex Sans", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace',
} as const;

/** Account IDs, UPI handles, hashes and amounts: mono with figures that line up. */
export const monoText = { fontFamily: fonts.mono, fontVariantNumeric: 'tabular-nums' } as const;

/** Tier colour: seal for High, ochre for Medium, verdigris for everything else. */
export const tierColor = (level?: string | null) => {
  const l = (level ?? '').toLowerCase();
  if (l.startsWith('high') || l.startsWith('critical') || l.includes('mule')) return tokens.seal;
  if (l.startsWith('med')) return tokens.ochre;
  return tokens.verdigris;
};

/** Tier colour from a 0-100 score: 70 and up High, 40 and up Medium. */
export const scoreColor = (score: number) => (score >= 70 ? tokens.seal : score >= 40 ? tokens.ochre : tokens.verdigris);

const focusRing = { outline: `2px solid ${tokens.thread}`, outlineOffset: 2 };

export const theme = createTheme({
  palette: {
    primary: { main: tokens.thread, light: alpha(tokens.thread, 0.08), contrastText: '#FFFFFF' },
    secondary: { main: tokens.ink },
    error: { main: tokens.seal, light: alpha(tokens.seal, 0.1) },
    warning: { main: tokens.ochre, light: alpha(tokens.ochre, 0.1) },
    success: { main: tokens.verdigris, light: alpha(tokens.verdigris, 0.1) },
    info: { main: tokens.thread },
    background: { default: tokens.paper, paper: tokens.sheet },
    text: { primary: tokens.ink, secondary: tokens.muted },
    divider: tokens.rule,
  },
  shape: { borderRadius: 4 },
  typography: {
    fontFamily: fonts.body,
    h1: { fontFamily: fonts.display, fontWeight: 700, fontSize: '2.75rem', letterSpacing: '-0.025em', lineHeight: 1.08 },
    h2: { fontFamily: fonts.display, fontWeight: 700, fontSize: '2rem', letterSpacing: '-0.02em', lineHeight: 1.15 },
    h3: { fontFamily: fonts.display, fontWeight: 700, fontSize: '1.75rem', letterSpacing: '-0.02em' },
    h4: { fontFamily: fonts.display, fontWeight: 700, fontSize: '1.75rem', letterSpacing: '-0.015em' },
    h5: { fontFamily: fonts.display, fontWeight: 700, fontSize: '1.5rem', letterSpacing: '-0.015em', lineHeight: 1.2 },
    h6: { fontFamily: fonts.display, fontWeight: 600, fontSize: '1.1875rem', letterSpacing: '-0.01em' },
    subtitle1: { fontWeight: 600, fontSize: '0.9375rem' },
    subtitle2: { fontWeight: 600, fontSize: '0.875rem' },
    body1: { fontSize: '0.9375rem', lineHeight: 1.55 },
    body2: { fontSize: '0.875rem', lineHeight: 1.5 },
    caption: { fontSize: '0.75rem', color: tokens.muted },
    overline: { textTransform: 'none', letterSpacing: 0, fontWeight: 600, fontSize: '0.75rem' },
    button: { fontFamily: fonts.body, fontWeight: 600, textTransform: 'none', letterSpacing: 0 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: tokens.paper, color: tokens.ink },
        '::selection': { backgroundColor: alpha(tokens.thread, 0.18) },
        ':focus-visible': focusRing,
      },
    },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: { root: { backgroundImage: 'none' }, outlined: { borderColor: tokens.rule } },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: { borderRadius: 10, border: `1px solid ${tokens.rule}`, backgroundColor: tokens.sheet, boxShadow: 'none' },
      },
    },
    MuiCardContent: { styleOverrides: { root: { padding: 24, '&:last-child': { paddingBottom: 24 } } } },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 4, fontWeight: 600, paddingInline: 16, '&.Mui-focusVisible': focusRing },
        outlined: { borderColor: tokens.rule, color: tokens.ink, backgroundColor: tokens.sheet, '&:hover': { borderColor: tokens.ink, backgroundColor: tokens.sheet } },
        text: { color: tokens.thread },
      },
      variants: [
        { props: { variant: 'contained', color: 'primary' }, style: { color: '#FFFFFF', '&:hover': { backgroundColor: '#2838B5' } } },
        { props: { variant: 'outlined', color: 'error' }, style: { color: tokens.seal, borderColor: alpha(tokens.seal, 0.4) } },
      ],
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 4, '&.Mui-focusVisible': focusRing } } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 4,
          backgroundColor: '#FFFFFF',
          '& .MuiOutlinedInput-notchedOutline': { borderColor: tokens.rule },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: tokens.muted },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: tokens.thread, borderWidth: 2 },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 4, fontWeight: 600, fontSize: '0.75rem', height: 24 },
        label: { paddingInline: 8 },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 40, borderBottom: `1px solid ${tokens.rule}` },
        indicator: { height: 2, backgroundColor: tokens.thread },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          minHeight: 40,
          textTransform: 'none',
          fontWeight: 600,
          fontSize: '0.875rem',
          color: tokens.muted,
          paddingInline: 4,
          marginRight: 20,
          minWidth: 0,
          '&.Mui-selected': { color: tokens.ink },
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderBottom: `1px solid ${tokens.rule}`, fontSize: '0.875rem', paddingBlock: 12 },
        head: { fontWeight: 600, color: tokens.muted, backgroundColor: tokens.sheet, fontSize: '0.8125rem', whiteSpace: 'nowrap' },
      },
    },
    MuiTableRow: {
      styleOverrides: { root: { '&.MuiTableRow-hover:hover': { backgroundColor: alpha(tokens.thread, 0.04) } } },
    },
    MuiTablePagination: { styleOverrides: { root: { borderTop: `1px solid ${tokens.rule}` } } },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 10, border: `1px solid ${tokens.rule}`, boxShadow: '0 24px 48px rgba(22,36,31,0.18)' } },
    },
    MuiDialogTitle: { styleOverrides: { root: { fontFamily: fonts.display, fontWeight: 700, fontSize: '1.1875rem' } } },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          borderRadius: 4,
          textTransform: 'none',
          fontWeight: 600,
          color: tokens.muted,
          borderColor: tokens.rule,
          backgroundColor: '#FFFFFF',
          '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: tokens.ink, color: '#FFFFFF' },
        },
      },
    },
    MuiSwitch: {
      styleOverrides: {
        switchBase: { '&.Mui-checked': { color: '#FFFFFF' }, '&.Mui-checked + .MuiSwitch-track': { backgroundColor: tokens.thread, opacity: 1 } },
        track: { backgroundColor: tokens.muted },
      },
    },
    MuiTooltip: {
      styleOverrides: { tooltip: { backgroundColor: tokens.ink, fontSize: '0.75rem', borderRadius: 4, padding: '6px 10px' } },
    },
    MuiLinearProgress: {
      styleOverrides: { root: { borderRadius: 2, backgroundColor: alpha(tokens.ink, 0.08) }, bar: { borderRadius: 2 } },
    },
    MuiAlert: { styleOverrides: { root: { borderRadius: 4 } } },
    MuiMenu: { styleOverrides: { paper: { border: `1px solid ${tokens.rule}`, boxShadow: '0 12px 28px rgba(22,36,31,0.12)' } } },
  },
});
