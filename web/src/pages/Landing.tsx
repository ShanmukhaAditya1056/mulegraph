import React, { useEffect, useRef } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Container, Grid, Typography, alpha } from '@mui/material';
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { tokens, fonts, monoText } from '../theme';
import Rosette from '../components/Guilloche';
import LiveRosette from '../components/LiveRosette';
import { ScoreRing, Tag } from '../components/ui';

/* Small line drawings for the four steps, in the same hairline style as the rosette. */
const stroke = { fill: 'none', stroke: tokens.ink, strokeWidth: 1.25, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const StepArt: React.FC<{ step: number }> = ({ step }) => (
  <svg width={72} height={48} viewBox="0 0 72 48" aria-hidden>
    {step === 1 && (
      <>
        {[10, 20, 30, 40].map((y, i) => <path key={y} {...stroke} d={`M${4 + i * 4} ${y} H${52 - i * 6}`} />)}
        <path {...stroke} d="M58 14 L66 24 L58 34" />
      </>
    )}
    {step === 2 && (
      <>
        <path {...stroke} d="M10 36 L28 12 L46 30 L64 10 M28 12 L46 30 L60 40" />
        {[[10, 36], [28, 12], [46, 30], [64, 10], [60, 40]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r={3.5} fill={tokens.sheet} stroke={tokens.ink} strokeWidth={1.25} />)}
      </>
    )}
    {step === 3 && (
      <>
        <circle cx={24} cy={24} r={16} {...stroke} stroke={tokens.rule} strokeWidth={4} />
        <path {...stroke} stroke={tokens.seal} strokeWidth={4} d="M24 8 A16 16 0 1 1 9.8 31.4" />
        {[16, 24, 32].map((y, i) => <path key={y} {...stroke} d={`M48 ${y} H${68 - i * 6}`} />)}
      </>
    )}
    {step === 4 && (
      <>
        <path {...stroke} d="M14 4 H44 L52 12 V44 H14 Z M44 4 V12 H52" />
        {[18, 24, 30].map((y) => <path key={y} {...stroke} d={`M20 ${y} H44`} />)}
        <circle cx={52} cy={38} r={8} fill={tokens.sheet} stroke={tokens.verdigris} strokeWidth={1.5} />
        <path {...stroke} stroke={tokens.verdigris} d="M48.5 38 L51 40.5 L55.5 35.5" />
      </>
    )}
  </svg>
);

const steps = [
  { title: 'Payments come in', body: 'UPI transfers stream in and are stored as they arrive.' },
  { title: 'They become a graph', body: 'Every account is a node and every payment an edge, so money hopping between accounts shows up as a path.' },
  { title: 'Each account gets a score', body: 'A graph model and a tabular model score each account for mule behaviour, and list the reasons.' },
  { title: 'You open a case', body: 'Follow the timeline, check evidence files against their SHA-256 hash, and print a report.' },
];

/* Static mini renderings for "What you see on the job". */
const MiniNetwork = () => {
  const nodes: [number, number, string][] = [[30, 70, tokens.ink], [80, 30, tokens.ink], [130, 64, tokens.seal], [180, 28, tokens.ochre], [190, 96, tokens.ink], [84, 104, tokens.ink]];
  const edges = [[0, 1], [1, 2], [5, 2], [2, 3], [2, 4], [0, 5]];
  return (
    <svg viewBox="0 0 220 130" width="100%" height={130} aria-hidden>
      {edges.map(([a, b]) => <line key={`${a}${b}`} x1={nodes[a][0]} y1={nodes[a][1]} x2={nodes[b][0]} y2={nodes[b][1]} stroke={tokens.edge} strokeWidth={1.25} />)}
      {nodes.map(([x, y, c], i) => <circle key={i} cx={x} cy={y} r={i === 2 ? 9 : 6} fill={c === tokens.ink ? tokens.sheet : c} stroke={c} strokeWidth={1.5} />)}
    </svg>
  );
};

const MiniScore = () => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5, height: 130 }}>
    <ScoreRing score={87} size={84} />
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 0.75 }}>
      {['Receives from 14 new senders', 'Forwards 96% within an hour', 'Two hops from a flagged mule'].map((r) => (
        <Typography component="li" key={r} variant="body2" sx={{ color: 'text.secondary', '&::before': { content: '""', display: 'inline-block', width: 6, height: 6, borderRadius: '50%', bgcolor: tokens.seal, mr: 1, verticalAlign: 'middle' } }}>
          {r}
        </Typography>
      ))}
    </Box>
  </Box>
);

const MiniEvidence = () => (
  <Box sx={{ height: 130, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 1.25 }}>
    <Typography sx={{ ...monoText, fontSize: '0.75rem', color: 'text.secondary', wordBreak: 'break-all' }}>sha256 9f2c…41ad</Typography>
    <Box sx={{ alignSelf: 'flex-start', border: `3px double ${tokens.verdigris}`, color: tokens.verdigris, px: 1.5, py: 0.75, borderRadius: 1, fontFamily: fonts.display, fontWeight: 700, transform: 'rotate(-2deg)' }}>
      Signature Valid
    </Box>
    <Box sx={{ alignSelf: 'flex-start' }}><Tag tone="ink">Case: CASE-1042</Tag></Box>
  </Box>
);

const views = [
  { title: 'The network around an account', body: 'See who sent money in, where it went next, and which neighbours are already flagged.', art: <MiniNetwork /> },
  { title: 'A score with its reasons', body: 'Every score lists the behaviour behind it, so you can explain a flag to the bank that holds the account.', art: <MiniScore /> },
  { title: 'Evidence you can check', body: 'Check a file against the SHA-256 hash stored when it was logged, before it goes into a report.', art: <MiniEvidence /> },
];

/** One step of the sequence. Its segment of the rail fills, and its number lights, as the reader scrolls to it. */
const Step: React.FC<{ i: number; progress: MotionValue<number>; reduced: boolean }> = ({ i, progress, reduced }) => {
  const fill = useTransform(progress, [i / steps.length, (i + 1) / steps.length], [0, 1]);
  const lit = useTransform(progress, [i / steps.length, i / steps.length + 0.08], [0.35, 1]);
  const s = steps[i];
  return (
    <Box component="li" sx={{ position: 'relative', pt: 2.5 }}>
      <Box aria-hidden sx={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, bgcolor: tokens.rule }}>
        <motion.div style={{ height: '100%', background: tokens.ink, transformOrigin: 'left center', scaleX: reduced ? 1 : fill }} />
      </Box>
      <motion.div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16, opacity: reduced ? 1 : lit }}>
        <Typography sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.5rem', lineHeight: 1 }}>{i + 1}</Typography>
        <StepArt step={i + 1} />
      </motion.div>
      <Typography variant="h6" component="h3" sx={{ mb: 1 }}>{s.title}</Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', lineHeight: 1.65 }}>{s.body}</Typography>
    </Box>
  );
};

const Landing: React.FC = () => {
  const reduced = !!useReducedMotion();
  const heroRef = useRef<HTMLElement>(null);
  const stepsRef = useRef<HTMLOListElement>(null);
  // 0 at the top of the page, 1 once the hero has scrolled out of view.
  const { scrollYProgress: heroProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] });
  // 0 as the steps enter the lower part of the screen, 1 once the last one is well in view.
  const { scrollYProgress: stepsProgress } = useScroll({ target: stepsRef, offset: ['start 0.85', 'end 0.6'] });
  const copyY = useTransform(heroProgress, [0, 1], [0, -80]);

  // Smooth scrolling on this page only; removed again when leaving it.
  useEffect(() => {
    if (reduced) return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.12 });
    return () => lenis.destroy();
  }, [reduced]);

  return (
    <Box sx={{ position: 'relative', bgcolor: tokens.paper, minHeight: '100vh' }}>
      {/* Hero */}
      <Box component="header" ref={heroRef} sx={{ position: 'relative', bgcolor: tokens.ink, color: tokens.white, overflow: 'hidden' }}>
        <Container maxWidth="lg" sx={{ py: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
              <Rosette size={30} color={tokens.threadOnInk} />
              <Typography sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.125rem' }}>MuleGraph</Typography>
            </Box>
            <Button component={RouterLink} to="/login" sx={{ color: tokens.white, '&:hover': { bgcolor: alpha(tokens.white, 0.08) } }}>
              Sign in
            </Button>
          </Box>

          <Grid container spacing={{ xs: 4, md: 6 }} sx={{ alignItems: 'center', py: { xs: 6, md: 10 } }}>
            <Grid size={{ xs: 12, md: 6 }}>
              <motion.div style={{ y: reduced ? 0 : copyY }}>
                <Typography
                  data-testid="landing-heading"
                  variant="h1"
                  sx={{ color: tokens.white, fontSize: { xs: '2.5rem', md: '3.75rem' }, lineHeight: 1.04, letterSpacing: '-0.03em', mb: 3 }}
                >
                  Follow the money to the mule.
                </Typography>
                <Typography sx={{ color: tokens.paperOnInk, fontSize: '1.125rem', lineHeight: 1.6, maxWidth: 520, mb: 4 }}>
                  MuleGraph links UPI payments into a network, scores every account for mule behaviour, and turns what it finds into a case you can act on.
                </Typography>
                <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                  <Button data-testid="landing-sign-in" component={RouterLink} to="/login" variant="contained" color="primary" size="large">
                    Sign in
                  </Button>
                  <Button
                    data-testid="landing-create-account"
                    component={RouterLink}
                    to="/login?mode=signup"
                    variant="outlined"
                    size="large"
                    sx={{ color: tokens.white, bgcolor: 'transparent', borderColor: tokens.ruleOnInk, '&:hover': { borderColor: tokens.white, bgcolor: alpha(tokens.white, 0.06) } }}
                  >
                    Create an account
                  </Button>
                </Box>
              </motion.div>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <Box sx={{ width: '100%', height: { xs: 340, sm: 420, md: 560 }, mr: { md: -4 } }}>
                <LiveRosette progress={heroProgress} />
              </Box>
            </Grid>
          </Grid>
        </Container>
      </Box>

      {/* How a ring is found: a real sequence, so it is numbered */}
      <Container maxWidth="lg" component="section" sx={{ py: { xs: 7, md: 10 } }}>
        <Typography variant="h2" sx={{ fontSize: { xs: '1.75rem', md: '2.25rem' }, mb: 5, maxWidth: 560 }}>
          How a mule ring is found
        </Typography>
        <Box component="ol" ref={stepsRef} data-testid="landing-steps" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: { xs: 4, md: 3 } }}>
          {steps.map((s, i) => (
            <Step key={s.title} i={i} progress={stepsProgress} reduced={reduced} />
          ))}
        </Box>
      </Container>

      {/* What you see on the job */}
      <Box component="section" sx={{ bgcolor: tokens.sheet, borderTop: `1px solid ${tokens.rule}`, borderBottom: `1px solid ${tokens.rule}` }}>
        <Container maxWidth="lg" sx={{ py: { xs: 7, md: 10 } }}>
          <Typography variant="h2" sx={{ fontSize: { xs: '1.75rem', md: '2.25rem' }, mb: 5 }}>What you see on the job</Typography>
          <Grid container spacing={3}>
            {views.map((v) => (
              <Grid size={{ xs: 12, md: 4 }} key={v.title}>
                <Box sx={{ border: `1px solid ${tokens.rule}`, borderRadius: '10px', bgcolor: tokens.paper, p: 3, height: '100%' }}>
                  <Box sx={{ mb: 2.5 }}>{v.art}</Box>
                  <Typography variant="h6" component="h3" sx={{ mb: 1 }}>{v.title}</Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary', lineHeight: 1.65 }}>{v.body}</Typography>
                </Box>
              </Grid>
            ))}
          </Grid>
        </Container>
      </Box>

      {/* Footer */}
      <Container maxWidth="lg" component="footer" sx={{ py: 5, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2, justifyContent: 'space-between', alignItems: { sm: 'center' } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Rosette size={22} />
          <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 560 }}>
            Built for bank fraud teams and cyber-crime cells investigating money-mule networks in UPI payments.
          </Typography>
        </Box>
        <Button component={RouterLink} to="/login" variant="outlined">Sign in</Button>
      </Container>
    </Box>
  );
};

export default Landing;
