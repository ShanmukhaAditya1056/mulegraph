import React, { useState } from 'react';
import { Alert, Box, ButtonBase, Card, CardContent, Drawer, IconButton, Typography, alpha, useMediaQuery, useTheme } from '@mui/material';
import { Bell, ClipboardList, FilePlus2, ShieldQuestion, BookOpen, LogOut, Menu, UserRound } from 'lucide-react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { fonts, tokens } from '../theme';
import Rosette from './Guilloche';

const drawerWidth = 248;
const NAV = [
  { text: 'Report a scam', icon: <FilePlus2 size={18} />, path: '/report', id: 'nav-report' },
  { text: 'My reports', icon: <ClipboardList size={18} />, path: '/reports', id: 'nav-reports' },
  { text: 'Notifications', icon: <Bell size={18} />, path: '/notifications', id: 'nav-notifications' },
  { text: 'Check before you pay', icon: <ShieldQuestion size={18} />, path: '/check', id: 'nav-check' },
];
const PROFILE = { text: 'Profile', icon: <UserRound size={18} />, path: '/profile', id: 'nav-profile' };
const titles: Record<string, string> = Object.fromEntries([...NAV, PROFILE].map((i) => [i.path, i.text]));
const isActive = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`);

const NavButton: React.FC<{ item: typeof PROFILE; active: boolean; onClick: () => void }> = ({ item, active, onClick }) => (
  <ButtonBase
    data-testid={item.id}
    onClick={onClick}
    aria-current={active ? 'page' : undefined}
    sx={{
      width: '100%', justifyContent: 'flex-start', gap: 1.5, px: 1.5, py: 1, borderRadius: 1, position: 'relative',
      color: active ? tokens.white : tokens.paperOnInk, bgcolor: active ? alpha(tokens.white, 0.08) : 'transparent',
      fontFamily: fonts.body, fontSize: '0.875rem', fontWeight: active ? 600 : 500, transition: 'background-color 120ms, color 120ms',
      '&:hover': { bgcolor: alpha(tokens.white, 0.06), color: tokens.white },
      '&.Mui-focusVisible': { outline: `2px solid ${tokens.threadOnInk}`, outlineOffset: 1 },
      '&::before': active ? { content: '""', position: 'absolute', left: -12, top: 8, bottom: 8, width: 3, borderRadius: 2, bgcolor: tokens.threadOnInk } : {},
    }}
  >
    <Box sx={{ display: 'flex', color: active ? tokens.threadOnInk : 'inherit' }}>{item.icon}</Box>
    {item.text}
  </ButtonBase>
);

export const Shell = ({ unread = 0 }: { unread?: number }) => {
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up('md'));
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { customer, user, logout } = useAuth();
  const go = (path: string) => { navigate(path); setOpen(false); };

  const name = customer?.displayName || 'Customer';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  const current = Object.keys(titles).find((p) => isActive(location.pathname, p));

  const sidebar = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.ink, color: tokens.paper }}>
      <Box sx={{ px: 3, pt: 3, pb: 2.5, display: 'flex', alignItems: 'center', gap: 1.25 }}>
        <Rosette size={30} color={tokens.threadOnInk} />
        <Typography sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.125rem', letterSpacing: '-0.01em', color: tokens.white }}>MuleGraph</Typography>
      </Box>
      <Box component="nav" aria-label="Main" sx={{ flex: 1, overflowY: 'auto', px: 1.5, pb: 2 }}>
        <Box sx={{ mt: 2 }}>
          <Typography sx={{ px: 1.5, mb: 0.75, fontSize: '0.75rem', fontWeight: 500, color: alpha(tokens.paper, 0.5) }}>Report</Typography>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
            {NAV.map((i) => <NavButton key={i.path} item={i.path === '/notifications' && unread ? { ...i, text: `Notifications (${unread})` } : i} active={isActive(location.pathname, i.path)} onClick={() => go(i.path)} />)}
          </Box>
        </Box>
      </Box>
      <Box sx={{ px: 1.5, py: 1.5, borderTop: `1px solid ${tokens.ruleOnInk}`, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        <NavButton item={PROFILE} active={isActive(location.pathname, PROFILE.path)} onClick={() => go(PROFILE.path)} />
        <ButtonBase
          data-testid="nav-user-manual" component="a" href="/user-manual.html" target="_blank" rel="noopener"
          sx={{
            width: '100%', justifyContent: 'flex-start', gap: 1.5, px: 1.5, py: 1, borderRadius: 1, color: tokens.paperOnInk,
            fontFamily: fonts.body, fontSize: '0.875rem', fontWeight: 500, '&:hover': { bgcolor: alpha(tokens.white, 0.06), color: tokens.white },
            '&.Mui-focusVisible': { outline: `2px solid ${tokens.threadOnInk}`, outlineOffset: 1 },
          }}
        >
          <BookOpen size={18} />
          User manual
        </ButtonBase>
        <ButtonBase
          data-testid="sign-out"
          onClick={logout}
          sx={{
            width: '100%', justifyContent: 'flex-start', gap: 1.5, px: 1.5, py: 1, borderRadius: 1, color: tokens.sealOnInk,
            fontFamily: fonts.body, fontSize: '0.875rem', fontWeight: 500, '&:hover': { bgcolor: alpha(tokens.sealOnInk, 0.1) },
            '&.Mui-focusVisible': { outline: `2px solid ${tokens.threadOnInk}`, outlineOffset: 1 },
          }}
        >
          <LogOut size={18} />
          Log Out
        </ButtonBase>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      <Drawer
        variant={wide ? 'permanent' : 'temporary'} open={wide || open} onClose={() => setOpen(false)} ModalProps={{ keepMounted: true }}
        sx={{ width: wide ? drawerWidth : 0, flexShrink: 0, '& .MuiDrawer-paper': { width: drawerWidth, boxSizing: 'border-box', border: 'none', bgcolor: tokens.ink } }}
      >
        {sidebar}
      </Drawer>
      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, px: { xs: 2, sm: 3, lg: 5 }, pb: 6 }}>
        <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2, mb: { xs: 2, md: 3 }, borderBottom: `1px solid ${tokens.rule}` }}>
          {!wide && <IconButton aria-label="Open menu" onClick={() => setOpen(true)} edge="start"><Menu size={20} /></IconButton>}
          <Typography sx={{ color: 'text.secondary', fontSize: '0.875rem', flex: 1, minWidth: 0 }} noWrap>{current ? titles[current] : ''}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ textAlign: 'right', minWidth: 0, display: { xs: 'none', sm: 'block' } }}>
              <Typography data-testid="signed-in-name" variant="subtitle2" noWrap>{name}</Typography>
              <Typography variant="caption" component="div" noWrap>{user?.email ?? customer?.email}</Typography>
            </Box>
            <Box aria-hidden sx={{ width: 36, height: 36, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: tokens.ink, color: tokens.white, fontFamily: fonts.display, fontWeight: 700, fontSize: '0.8125rem', flexShrink: 0 }}>
              {initials || 'C'}
            </Box>
          </Box>
        </Box>
        <Box data-testid="simulated-banner" role="note" sx={{ mb: 3 }}>
          <Alert severity="info" sx={{ py: 0 }}>Demonstration system. This is not an official complaint channel. In an emergency call your bank and the 1930 cyber helpline.</Alert>
        </Box>
        <Outlet />
      </Box>
    </Box>
  );
};

/** A page with no sidebar (account states, email check): a centred card, as in the staff app. */
export const Plain = ({ children }: { children: React.ReactNode }) => (
  <Box sx={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', bgcolor: 'background.default', px: 2 }}>
    <Card sx={{ maxWidth: 460, width: '100%' }}>
      <CardContent sx={{ p: { xs: 3, sm: 4.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 4 }}>
          <Rosette size={26} />
          <Typography sx={{ fontFamily: fonts.display, fontWeight: 700 }}>MuleGraph</Typography>
        </Box>
        {children}
        <Box data-testid="simulated-banner" role="note" sx={{ mt: 3 }}>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>Demonstration system. Not an official complaint channel.</Typography>
        </Box>
      </CardContent>
    </Card>
  </Box>
);
