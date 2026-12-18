import React, { useState } from 'react';
import axios from 'axios';
import { Box, Button, IconButton, InputAdornment, Link, TextField, Typography, alpha, useMediaQuery } from '@mui/material';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { API_ORIGIN } from '../lib/api';
import { fonts, theme, tokens } from '../theme';
import Rosette from '../components/Guilloche';
import LiveRosette from '../components/LiveRosette';

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'Email or password is not right.',
  'auth/wrong-password': 'Email or password is not right.',
  'auth/user-not-found': 'Email or password is not right.',
  'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
  'auth/weak-password': 'Use at least 8 characters for the password.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/network-request-failed': 'Could not reach the sign-in service. Check your connection.',
};
const explain = (e: unknown) => MESSAGES[(e as { code?: string })?.code ?? ''] ?? 'Could not complete that. Try again.';

export default function SignIn() {
  const [tab, setTab] = useState<'in' | 'up' | 'reset'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const wide = useMediaQuery(theme.breakpoints.up('md'), { noSsr: true });
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(''); setNote(''); setBusy(true);
    try {
      if (tab === 'in') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else if (tab === 'up') {
        if (password.length < 8) { setError(MESSAGES['auth/weak-password']); return; }
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() });
        await sendEmailVerification(cred.user);
        // Make the customer record now, so the person is a customer even if they close the tab before verifying.
        await axios.post(`${API_ORIGIN}/api/auth/customer/register-complete`, { displayName: name.trim() || undefined }, {
          headers: { Authorization: `Bearer ${await cred.user.getIdToken()}` },
        }).catch(() => undefined); // the app retries this after sign-in
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        setNote('If an account exists for this email, a reset link is on its way.');
      }
    } catch (e) {
      // A reset never says whether the email is registered.
      if (tab === 'reset') setNote('If an account exists for this email, a reset link is on its way.');
      else setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const label = (text: string, htmlFor: string, mt = 0) => (
    <Typography variant="subtitle2" component="label" htmlFor={htmlFor} sx={{ display: 'block', mb: 0.75, mt, color: tokens.ink }}>{text}</Typography>
  );
  const icon = (i: React.ReactNode) => <InputAdornment position="start"><Box sx={{ display: 'flex', color: tokens.muted }}>{i}</Box></InputAdornment>;
  const heading = tab === 'up' ? 'Create Account' : tab === 'reset' ? 'Reset Password' : 'Welcome Back';
  const sub = tab === 'up' ? 'Sign up to report a scam' : tab === 'reset' ? 'We will email you a link' : 'Sign in to report a scam payment';
  const switchTo = (v: 'in' | 'up' | 'reset') => { setTab(v); setError(''); setNote(''); };

  return (
    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, minHeight: '100vh', bgcolor: 'background.default' }}>
      <Box sx={{ flexBasis: { md: '52%', lg: '56%' }, position: 'relative', bgcolor: tokens.ink, color: tokens.paper, px: { xs: 3, sm: 6, lg: 10 }, py: { xs: 5, md: 7 }, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {wide && (
          <Box aria-hidden sx={{ position: 'absolute', right: -140, top: '50%', transform: 'translateY(-50%)', width: 600, height: 600, opacity: 0.6, pointerEvents: 'none' }}>
            <LiveRosette />
          </Box>
        )}
        <Box sx={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 1.25, color: tokens.white, alignSelf: 'flex-start' }}>
          <Rosette size={30} color={tokens.threadOnInk} />
          <Typography sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.125rem' }}>MuleGraph</Typography>
        </Box>
        <Box sx={{ position: 'relative', my: 'auto', py: { xs: 5, md: 8 }, maxWidth: 520 }}>
          <Typography variant="h2" component="p" sx={{ color: tokens.white, fontSize: { xs: '2rem', md: '2.75rem' }, mb: 2.5 }}>Lost money to a scam? Tell your bank.</Typography>
          <Typography sx={{ color: tokens.paperOnInk, fontSize: '1.0625rem', lineHeight: 1.6, mb: 5 }}>
            File one report with the payment details and a screenshot. Your bank checks it and takes it from there. You do not need to do anything else.
          </Typography>
          <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: { xs: 'none', md: 'flex' }, flexDirection: 'column', gap: 2.25 }}>
            {[
              ['Quick to file', 'The UTR, the amount, who you paid and a screenshot.'],
              ['Checked by a person', 'Your bank compares the report with its own records before anything is done.'],
              ['Kept private', 'Screenshots are stored encrypted and only your bank can open them.'],
            ].map(([title, body]) => (
              <Box component="li" key={title} sx={{ display: 'grid', gridTemplateColumns: '14px 1fr', columnGap: 1.75 }}>
                <Box aria-hidden sx={{ mt: '7px', width: 8, height: 8, borderRadius: '50%', border: `1.5px solid ${tokens.threadOnInk}` }} />
                <Box>
                  <Typography sx={{ color: tokens.white, fontWeight: 600, fontSize: '0.9375rem' }}>{title}</Typography>
                  <Typography sx={{ color: tokens.paperOnInk, fontSize: '0.875rem', lineHeight: 1.55 }}>{body}</Typography>
                </Box>
              </Box>
            ))}
          </Box>
        </Box>
        <Typography variant="caption" data-testid="simulated-banner" sx={{ position: 'relative', color: alpha(tokens.paper, 0.5) }}>
          Demonstration system. This is not an official complaint channel. In an emergency call your bank and the 1930 cyber helpline.
        </Typography>
      </Box>

      <Box sx={{ flex: 1, px: { xs: 3, sm: 6, lg: 10 }, py: { xs: 5, md: 7 }, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
        <Box sx={{ width: '100%', maxWidth: 420 }}>
          <Box sx={{ mb: 4 }}>
            <Typography data-testid="login-heading" variant="h4" component="h1" sx={{ mb: 1 }}>{heading}</Typography>
            <Typography variant="body1" sx={{ color: 'text.secondary' }}>{sub}</Typography>
          </Box>
          <form onSubmit={submit} noValidate>
            {error && (
              <Typography data-testid="auth-error" role="alert" variant="body2" sx={{ mb: 2.5, color: tokens.seal, bgcolor: alpha(tokens.seal, 0.07), borderLeft: `3px solid ${tokens.seal}`, px: 1.5, py: 1.25, borderRadius: 1 }}>{error}</Typography>
            )}
            {note && (
              <Typography data-testid="auth-note" role="status" variant="body2" sx={{ mb: 2.5, color: tokens.verdigris, bgcolor: alpha(tokens.verdigris, 0.08), borderLeft: `3px solid ${tokens.verdigris}`, px: 1.5, py: 1.25, borderRadius: 1 }}>{note}</Typography>
            )}
            {tab === 'up' && (
              <Box sx={{ mb: 2.5 }}>
                {label('Full Name', 'input-name')}
                <TextField id="input-name" fullWidth placeholder="Asha Rao" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name"
                  slotProps={{ htmlInput: { 'data-testid': 'input-name', maxLength: 100 }, input: { startAdornment: icon(<User size={18} />) } }} />
              </Box>
            )}
            {label('Email Address', 'input-email')}
            <TextField id="input-email" fullWidth type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required sx={{ mb: 2.5 }}
              slotProps={{ htmlInput: { 'data-testid': 'input-email' }, input: { startAdornment: icon(<Mail size={18} />) } }} />
            {tab !== 'reset' && (
              <>
                {label('Password', 'input-password')}
                <TextField id="input-password" fullWidth type={show ? 'text' : 'password'} placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required
                  autoComplete={tab === 'up' ? 'new-password' : 'current-password'} helperText={tab === 'up' ? 'At least 8 characters.' : undefined}
                  slotProps={{
                    htmlInput: { 'data-testid': 'input-password' },
                    input: {
                      startAdornment: icon(<Lock size={18} />),
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton onClick={() => setShow(!show)} edge="end" size="small" aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</IconButton>
                        </InputAdornment>
                      ),
                    },
                  }} />
              </>
            )}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', mt: 1, mb: 3, minHeight: 24 }}>
              {tab === 'in' && <Link component="button" type="button" data-testid="forgot-password" onClick={() => switchTo('reset')} variant="body2" underline="hover" sx={{ fontWeight: 600 }}>Forgot Password?</Link>}
              {tab === 'reset' && <Link component="button" type="button" onClick={() => switchTo('in')} variant="body2" underline="hover" sx={{ fontWeight: 600 }}>Back to sign in</Link>}
            </Box>
            <Button data-testid="submit-auth" type="submit" fullWidth variant="contained" size="large" disabled={busy || !email || (tab !== 'reset' && !password)} sx={{ py: 1.4, mb: 3, fontSize: '0.9375rem' }}>
              {busy ? 'Please wait...' : tab === 'in' ? 'Sign In' : tab === 'up' ? 'Create Account' : 'Send Reset Link'}
            </Button>
            {tab !== 'reset' && (
              <Typography variant="body2" align="center" sx={{ color: 'text.secondary' }}>
                {tab === 'up' ? 'Already have an account?' : "Don't have an account?"}{' '}
                <Link component="button" type="button" data-testid={tab === 'up' ? 'tab-sign-in' : 'tab-sign-up'} onClick={() => switchTo(tab === 'up' ? 'in' : 'up')} underline="hover" sx={{ fontWeight: 600, verticalAlign: 'baseline' }}>
                  {tab === 'up' ? 'Sign In' : 'Create an Account'}
                </Link>
              </Typography>
            )}
          </form>
        </Box>
      </Box>
    </Box>
  );
}
