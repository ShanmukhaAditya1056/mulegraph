import React, { useState } from 'react';
import {
  Box,
  Typography,
  TextField,
  Button,
  Checkbox,
  FormControlLabel,
  Link,
  Divider,
  InputAdornment,
  IconButton,
  alpha,
  useMediaQuery,
} from '@mui/material';
import { Mail, Lock, Eye, EyeOff } from 'lucide-react';
import { useNavigate, useSearchParams, Link as RouterLink } from 'react-router-dom';
import { tokens, fonts, theme } from '../theme';
import Rosette from '../components/Guilloche';
import LiveRosette from '../components/LiveRosette';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  sendEmailVerification,
  updateProfile,
  sendPasswordResetEmail,
  signInWithPopup,
  GoogleAuthProvider,
  OAuthProvider
} from 'firebase/auth';
import { auth } from '../lib/firebase';

const Login: React.FC = () => {
  const wide = useMediaQuery(theme.breakpoints.up('md'), { noSsr: true });
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  // The landing page's "Create an account" opens this form in sign-up mode
  const [isSignUp, setIsSignUp] = useState(searchParams.get('mode') === 'signup');
  const [showPassword, setShowPassword] = useState(false);

  const getFriendlyError = (errCode: string, defaultMsg: string) => {
    if (errCode === 'auth/invalid-credential' || errCode === 'auth/wrong-password' || errCode === 'auth/user-not-found') {
      return "Email or password is wrong.";
    }
    if (errCode === 'auth/email-already-in-use') {
      return "This email is already registered. Please sign in.";
    }
    if (errCode === 'auth/weak-password') {
      return "Password should be at least 6 characters.";
    }
    return defaultMsg;
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    
    try {
      if (isSignUp) {
        if (!firstName || !lastName) {
          throw new Error("First name and last name are required.");
        }
        if (password !== confirmPassword) {
          throw new Error("Passwords do not match.");
        }
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(userCredential.user, {
          displayName: `${firstName} ${lastName}`
        });
        await sendEmailVerification(userCredential.user);
        navigate('/verify-email', { replace: true });
      } else {
        const userCredential = await signInWithEmailAndPassword(auth, email, password);
        // Check hard gating immediately
        if (userCredential.user.emailVerified) {
          navigate('/dashboard', { replace: true });
        } else {
          navigate('/verify-email', { replace: true });
        }
      }
    } catch (err: any) {
      setError(getFriendlyError(err.code, err.message || `Failed to ${isSignUp ? 'create account' : 'sign in'}.`));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) {
      setError("Please enter your email address first to reset password.");
      return;
    }
    try {
      setError('');
      setLoading(true);
      await sendPasswordResetEmail(auth, email);
      setMessage("Password reset email sent! Check your inbox.");
    } catch (err: any) {
      setError(getFriendlyError(err.code, err.message || "Failed to send reset email."));
    } finally {
      setLoading(false);
    }
  };

  const handleOAuth = async (providerName: 'google' | 'microsoft') => {
    try {
      setError('');
      setLoading(true);
      const provider = providerName === 'google' 
        ? new GoogleAuthProvider() 
        : new OAuthProvider('microsoft.com');
      
      const userCredential = await signInWithPopup(auth, provider);
      
      if (userCredential.user.emailVerified || providerName === 'google') {
        navigate('/dashboard', { replace: true });
      } else {
        navigate('/verify-email', { replace: true });
      }
    } catch (err: any) {
      setError(err.message || `Failed to sign in with ${providerName}. Make sure it is enabled in Firebase Console.`);
    } finally {
      setLoading(false);
    }
  };


  const label = (text: string, htmlFor: string, mt = 0) => (
    <Typography variant="subtitle2" component="label" htmlFor={htmlFor} sx={{ display: 'block', mb: 0.75, mt, color: tokens.ink }}>
      {text}
    </Typography>
  );
  const fieldIcon = (icon: React.ReactNode) => <InputAdornment position="start"><Box sx={{ display: 'flex', color: tokens.muted }}>{icon}</Box></InputAdornment>;
  const toggle = (testId: string) => (
    <InputAdornment position="end">
      <IconButton data-testid={testId} onClick={() => setShowPassword(!showPassword)} edge="end" size="small" aria-label={showPassword ? 'Hide password' : 'Show password'}>
        {showPassword ? <EyeOff size={18} color={tokens.muted} /> : <Eye size={18} color={tokens.muted} />}
      </IconButton>
    </InputAdornment>
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, minHeight: '100vh', bgcolor: 'background.default' }}>
      {/* Left: what MuleGraph is, on ink with the live guilloche ring */}
      <Box
        sx={{
          flexBasis: { md: '52%', lg: '56%' },
          position: 'relative',
          bgcolor: tokens.ink,
          color: tokens.paper,
          px: { xs: 3, sm: 6, lg: 10 },
          py: { xs: 5, md: 7 },
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Only on wide screens: on phones the panel sits above the form and must stay short. */}
        {wide && (
          <Box aria-hidden sx={{ position: 'absolute', right: -140, top: '50%', transform: 'translateY(-50%)', width: 600, height: 600, opacity: 0.6, pointerEvents: 'none' }}>
            <LiveRosette />
          </Box>
        )}

        <Box
          component={RouterLink}
          to="/"
          sx={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 1.25, color: tokens.white, textDecoration: 'none', alignSelf: 'flex-start' }}
        >
          <Rosette size={30} color={tokens.threadOnInk} />
          <Typography sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.125rem' }}>MuleGraph</Typography>
        </Box>

        <Box sx={{ position: 'relative', my: 'auto', py: { xs: 5, md: 8 }, maxWidth: 520 }}>
          <Typography variant="h2" component="p" sx={{ color: tokens.white, fontSize: { xs: '2rem', md: '2.75rem' }, mb: 2.5 }}>
            Follow the money to the mule.
          </Typography>
          <Typography sx={{ color: tokens.paperOnInk, fontSize: '1.0625rem', lineHeight: 1.6, mb: 5 }}>
            MuleGraph links UPI payments into a network, scores every account for mule behaviour, and turns what it finds into a case you can act on.
          </Typography>
          <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: { xs: 'none', md: 'flex' }, flexDirection: 'column', gap: 2.25 }}>
            {[
              ['See the ring, not just the payment', 'Every account is a node; money that fans in and out again shows up as a shape.'],
              ['A score with its reasons', 'Each suspect score says why: pass-through, burst timing, new counterparties.'],
              ['Evidence that holds up', 'Screenshots are hashed when stored, so any later change is caught.'],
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

        <Typography variant="caption" sx={{ position: 'relative', display: { xs: 'none', md: 'block' }, color: alpha(tokens.paper, 0.5) }}>
          © 2026 MuleGraph AI. All rights reserved.
        </Typography>
      </Box>

      {/* Right: the form */}
      <Box
        sx={{
          flex: 1,
          px: { xs: 3, sm: 6, lg: 10 },
          py: { xs: 5, md: 7 },
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <Box sx={{ width: '100%', maxWidth: 420 }}>
          <Box sx={{ mb: 4 }}>
            <Typography data-testid="login-heading" variant="h4" component="h1" sx={{ mb: 1 }}>
              {isSignUp ? 'Create Account' : 'Welcome Back'}
            </Typography>
            <Typography variant="body1" sx={{ color: 'text.secondary' }}>
              {isSignUp ? 'Sign up to get started' : 'Sign in to your account to continue'}
            </Typography>
          </Box>

          <form onSubmit={handleSignIn}>
            {error && (
              <Typography
                data-testid="login-error"
                role="alert"
                variant="body2"
                sx={{ mb: 2.5, color: tokens.seal, bgcolor: alpha(tokens.seal, 0.07), borderLeft: `3px solid ${tokens.seal}`, px: 1.5, py: 1.25, borderRadius: 1 }}
              >
                {error}
              </Typography>
            )}
            {message && (
              <Typography
                data-testid="login-message"
                role="status"
                variant="body2"
                sx={{ mb: 2.5, color: tokens.verdigris, bgcolor: alpha(tokens.verdigris, 0.08), borderLeft: `3px solid ${tokens.verdigris}`, px: 1.5, py: 1.25, borderRadius: 1 }}
              >
                {message}
              </Typography>
            )}

            {isSignUp && (
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 2, mb: 2.5 }}>
                <Box>
                  {label('First Name', 'login-first-name')}
                  <TextField
                    id="login-first-name"
                    fullWidth
                    placeholder="John"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                    slotProps={{ htmlInput: { 'data-testid': 'login-first-name' } }}
                  />
                </Box>
                <Box sx={{ mt: { xs: 2.5, sm: 0 } }}>
                  {label('Last Name', 'login-last-name')}
                  <TextField
                    id="login-last-name"
                    fullWidth
                    placeholder="Doe"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    required
                    slotProps={{ htmlInput: { 'data-testid': 'login-last-name' } }}
                  />
                </Box>
              </Box>
            )}

            {label('Email Address', 'login-email')}
            <TextField
              id="login-email"
              fullWidth
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              sx={{ mb: 2.5 }}
              slotProps={{ htmlInput: { 'data-testid': 'login-email' }, input: { startAdornment: fieldIcon(<Mail size={18} />) } }}
            />

            {label('Password', 'login-password')}
            <TextField
              id="login-password"
              fullWidth
              type={showPassword ? 'text' : 'password'}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              slotProps={{
                htmlInput: { 'data-testid': 'login-password' },
                input: { startAdornment: fieldIcon(<Lock size={18} />), endAdornment: toggle('login-toggle-password') },
              }}
            />

            {isSignUp && (
              <>
                {label('Confirm Password', 'login-confirm-password', 2.5)}
                <TextField
                  id="login-confirm-password"
                  fullWidth
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  slotProps={{
                    htmlInput: { 'data-testid': 'login-confirm-password' },
                    input: { startAdornment: fieldIcon(<Lock size={18} />), endAdornment: toggle('login-toggle-confirm-password') },
                  }}
                />
              </>
            )}

            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 1, mb: 3 }}>
              <FormControlLabel
                control={<Checkbox defaultChecked slotProps={{ input: { 'data-testid': 'login-keep-signed-in' } as React.InputHTMLAttributes<HTMLInputElement> }} />}
                label={<Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 500 }}>Keep me signed in</Typography>}
              />
              {!isSignUp && (
                <Link component="button" type="button" data-testid="login-forgot-password" onClick={handleForgotPassword} variant="body2" underline="hover" sx={{ fontWeight: 600 }}>
                  Forgot Password?
                </Link>
              )}
            </Box>

            <Button data-testid="login-submit" type="submit" fullWidth variant="contained" size="large" disabled={loading} sx={{ py: 1.4, mb: 3, fontSize: '0.9375rem' }}>
              {loading ? (isSignUp ? 'Creating Account...' : 'Signing In...') : isSignUp ? 'Create Account' : 'Sign In'}
            </Button>

            <Box sx={{ display: 'flex', alignItems: 'center', mb: 3 }}>
              <Divider sx={{ flexGrow: 1 }} />
              <Typography variant="body2" sx={{ px: 2, color: 'text.secondary' }}>
                or continue with
              </Typography>
              <Divider sx={{ flexGrow: 1 }} />
            </Box>

            <Button fullWidth variant="outlined" data-testid="login-google" onClick={() => handleOAuth('google')} disabled={loading} sx={{ py: 1.1, mb: 4 }}>
              <img src="https://www.svgrepo.com/show/475656/google-color.svg" alt="Google" style={{ width: 20, height: 20, marginRight: 10 }} />
              Continue with Google
            </Button>

            <Typography variant="body2" align="center" sx={{ color: 'text.secondary' }}>
              {isSignUp ? 'Already have an account?' : "Don't have an account?"}{' '}
              <Link component="button" type="button" data-testid="login-mode-toggle" onClick={() => setIsSignUp(!isSignUp)} underline="hover" sx={{ fontWeight: 600, verticalAlign: 'baseline' }}>
                {isSignUp ? 'Sign In' : 'Create an Account'}
              </Link>
            </Typography>
          </form>
        </Box>
      </Box>
    </Box>
  );
};

export default Login;
