import React from 'react';
import { Box, Card, Typography, alpha, type SxProps, type Theme } from '@mui/material';
import { tokens, fonts, tierColor, scoreColor } from '../../theme';

/** Page title, one line on what the page is for, and the page's own actions on the right. */
export const PageHeader: React.FC<{
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  titleTestId?: string;
  descriptionTestId?: string;
}> = ({ title, description, actions, titleTestId, descriptionTestId }) => (
  <Box
    sx={{
      display: 'flex',
      alignItems: { xs: 'flex-start', md: 'flex-end' },
      justifyContent: 'space-between',
      flexDirection: { xs: 'column', md: 'row' },
      gap: 2,
      mb: 3.5,
    }}
  >
    <Box sx={{ maxWidth: 720 }}>
      <Typography variant="h5" component="h1" data-testid={titleTestId}>
        {title}
      </Typography>
      {description && (
        <Typography data-testid={descriptionTestId} variant="body2" sx={{ color: 'text.secondary', mt: 0.75 }}>
          {description}
        </Typography>
      )}
    </Box>
    {actions && <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>{actions}</Box>}
  </Box>
);

/** Sheet surface. With a title it gets a header row; set `flush` for tables and graphs that run edge to edge. */
export const Panel: React.FC<{
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  flush?: boolean;
  children?: React.ReactNode;
  sx?: SxProps<Theme>;
  bodySx?: SxProps<Theme>;
  'data-testid'?: string;
  className?: string;
}> = ({ title, description, actions, flush, children, sx, bodySx, className, ...rest }) => (
  <Card className={className} data-testid={rest['data-testid']} sx={{ display: 'flex', flexDirection: 'column', ...sx }}>
    {(title || actions) && (
      <Box
        sx={{
          px: 3,
          pt: 2.5,
          pb: flush ? 2 : 0,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 2,
          borderBottom: flush ? `1px solid ${tokens.rule}` : 'none',
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          {title && (
            <Typography variant="h6" component="h2" sx={{ fontSize: '1rem' }}>
              {title}
            </Typography>
          )}
          {description && (
            <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25 }}>
              {description}
            </Typography>
          )}
        </Box>
        {actions && <Box sx={{ display: 'flex', gap: 1, flexShrink: 0 }}>{actions}</Box>}
      </Box>
    )}
    <Box sx={{ p: flush ? 0 : 3, pt: flush ? 0 : title ? 2 : 3, flex: 1, minWidth: 0, ...bodySx }}>{children}</Box>
  </Card>
);

/** One figure and what it counts. `tone` colours the figure only when the number itself is a warning. */
export const Stat: React.FC<{
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'seal' | 'ochre' | 'verdigris';
  icon?: React.ReactNode;
  testId?: string;
  valueTestId?: string;
  labelTestId?: string;
  hintTestId?: string;
}> = ({ label, value, hint, tone, icon, testId, valueTestId, labelTestId, hintTestId }) => (
  <Card data-testid={testId} sx={{ p: 2.5, height: '100%', display: 'flex', flexDirection: 'column', gap: 1 }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary' }}>
      {icon && <Box sx={{ display: 'flex', color: tone ? tokens[tone] : tokens.muted }}>{icon}</Box>}
      <Typography data-testid={labelTestId} variant="body2" sx={{ color: 'text.secondary', fontWeight: 500 }}>
        {label}
      </Typography>
    </Box>
    <Typography
      data-testid={valueTestId}
      sx={{
        fontFamily: fonts.display,
        fontWeight: 700,
        fontSize: '2rem',
        lineHeight: 1.1,
        letterSpacing: '-0.02em',
        fontVariantNumeric: 'tabular-nums',
        color: tone ? tokens[tone] : tokens.ink,
      }}
    >
      {value}
    </Typography>
    {hint && (
      <Typography data-testid={hintTestId} variant="caption" sx={{ color: 'text.secondary', mt: 'auto' }}>
        {hint}
      </Typography>
    )}
  </Card>
);

/** Risk label with a tier mark. The text is shown as given, so callers keep their exact wording. */
export const RiskChip: React.FC<{ level?: string | null; label?: React.ReactNode; testId?: string; size?: 'small' | 'medium' }> = ({
  level,
  label,
  testId,
  size = 'small',
}) => {
  const color = tierColor(level);
  return (
    <Box
      component="span"
      data-testid={testId}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1,
        height: size === 'small' ? 24 : 28,
        borderRadius: 1,
        fontSize: size === 'small' ? '0.75rem' : '0.8125rem',
        fontWeight: 600,
        whiteSpace: 'nowrap',
        color,
        bgcolor: alpha(color, 0.09),
        border: `1px solid ${alpha(color, 0.28)}`,
      }}
    >
      <Box component="span" aria-hidden sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
      {label ?? level}
    </Box>
  );
};

/** Neutral status label (case status, verification state) with an optional tone. */
export const Tag: React.FC<{ children: React.ReactNode; tone?: 'seal' | 'ochre' | 'verdigris' | 'thread' | 'ink'; testId?: string }> = ({
  children,
  tone = 'ink',
  testId,
}) => {
  const color = tokens[tone];
  return (
    <Box
      component="span"
      data-testid={testId}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        px: 1,
        height: 24,
        borderRadius: 1,
        fontSize: '0.75rem',
        fontWeight: 600,
        whiteSpace: 'nowrap',
        color,
        bgcolor: alpha(color, tone === 'ink' ? 0.06 : 0.09),
      }}
    >
      {children}
    </Box>
  );
};

/** 0-100 score drawn as a ring filled to the score, number in the middle. */
export const ScoreRing: React.FC<{ score: number; size?: number; color?: string; testId?: string; label?: React.ReactNode }> = ({
  score,
  size = 96,
  color,
  testId,
  label,
}) => {
  const stroke = Math.max(4, size * 0.075);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, score));
  const tone = color ?? scoreColor(clamped);
  return (
    <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill={alpha(tone, 0.07)} stroke={alpha(tokens.ink, 0.08)} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(c * clamped) / 100} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <Typography
          data-testid={testId}
          sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: size * 0.3, lineHeight: 1, color: tone, fontVariantNumeric: 'tabular-nums' }}
        >
          {Math.round(clamped)}
        </Typography>
        {label && <Typography sx={{ fontSize: Math.max(10, size * 0.11), color: 'text.secondary', mt: 0.5 }}>{label}</Typography>}
      </Box>
    </Box>
  );
};

/** Nothing to show yet: what happened and what to do next. */
export const EmptyState: React.FC<{ icon?: React.ReactNode; title: React.ReactNode; body?: React.ReactNode; action?: React.ReactNode; testId?: string }> = ({
  icon,
  title,
  body,
  action,
  testId,
}) => (
  <Box data-testid={testId} sx={{ py: 6, px: 3, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
    {icon && <Box sx={{ color: tokens.muted, mb: 1, display: 'flex' }}>{icon}</Box>}
    <Typography variant="subtitle1">{title}</Typography>
    {body && (
      <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 420 }}>
        {body}
      </Typography>
    )}
    {action && <Box sx={{ mt: 1.5 }}>{action}</Box>}
  </Box>
);
