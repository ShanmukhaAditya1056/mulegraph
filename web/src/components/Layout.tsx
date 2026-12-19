import React, { useState } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { Box, Drawer, Typography, IconButton, useMediaQuery, useTheme, alpha, ButtonBase } from '@mui/material';
import {
  LayoutDashboard,
  ArrowRightLeft,
  Network,
  Search,
  FileText,
  BarChart2,
  Database,
  Settings,
  Clock,
  BrainCircuit,
  Briefcase,
  ShieldCheck,
  LogOut,
  Menu,
  Users,
  Bell,
  AtSign,
  History,
  ListChecks,
  Landmark, Scale,
  Megaphone,
  BookOpen,
  UserRoundSearch,
} from 'lucide-react';
import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { ADMINS, ALL_ROLES, CASE_READERS, REPORT_READERS, SIMULATOR_USERS, hasRole, ROLE_NAMES, type Role } from '../lib/roles';
import { tokens, fonts } from '../theme';
import Rosette from './Guilloche';

const drawerWidth = 248;

type NavItem = { text: string; icon: React.ReactNode; path: string; roles?: readonly Role[] }; // no roles: everyone

// Grouped by the investigator's workflow: watch, dig in, prove, feed the model.
const groups: { name: string; items: NavItem[] }[] = [
  {
    name: 'Monitor',
    items: [
      { text: 'Dashboard', icon: <LayoutDashboard size={18} />, path: '/dashboard' },
      { text: 'Alert queue', icon: <ListChecks size={18} />, path: '/queue', roles: CASE_READERS },
      { text: 'Alerts', icon: <Bell size={18} />, path: '/alerts' },
      { text: 'Transactions', icon: <ArrowRightLeft size={18} />, path: '/transactions' },
      { text: 'Analytics', icon: <BarChart2 size={18} />, path: '/analytics' },
    ],
  },
  {
    name: 'Investigate',
    items: [
      { text: 'Cases', icon: <Briefcase size={18} />, path: '/cases', roles: CASE_READERS },
      { text: 'Complaints', icon: <Megaphone size={18} />, path: '/complaints', roles: CASE_READERS },
      { text: 'Customer reports', icon: <UserRoundSearch size={18} />, path: '/customer-reports', roles: REPORT_READERS },
      { text: 'Bank actions', icon: <Landmark size={18} />, path: '/actions', roles: ALL_ROLES },
      { text: 'Appeals', icon: <Scale size={18} />, path: '/appeals', roles: ALL_ROLES },
      { text: 'Check UPI', icon: <AtSign size={18} />, path: '/check-upi' },
      { text: 'Investigations', icon: <Search size={18} />, path: '/investigations' },
      { text: 'Networks', icon: <Network size={18} />, path: '/networks' },
      { text: 'Timeline', icon: <Clock size={18} />, path: '/timeline' },
      { text: 'AI Explanations', icon: <BrainCircuit size={18} />, path: '/explanation' },
    ],
  },
  {
    name: 'Evidence and reports',
    items: [
      { text: 'Evidence', icon: <ShieldCheck size={18} />, path: '/evidence', roles: CASE_READERS },
      { text: 'Reports', icon: <FileText size={18} />, path: '/reports' },
    ],
  },
  { name: 'Data', items: [{ text: 'Dataset', icon: <Database size={18} />, path: '/dataset', roles: SIMULATOR_USERS }] },
  { name: 'Administration', items: [{ text: 'Users and roles', icon: <Users size={18} />, path: '/admin', roles: ADMINS }] },
];

const settingsItem: NavItem = { text: 'Settings', icon: <Settings size={18} />, path: '/settings' };
const activityItem: NavItem = { text: 'Your activity', icon: <History size={18} />, path: '/activity' };

const titles: Record<string, string> = Object.fromEntries(
  [...groups.flatMap((g) => g.items), settingsItem, activityItem].map((i) => [i.path, i.text]),
);

const isActive = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`);

const NavButton: React.FC<{ item: NavItem; active: boolean; onClick: () => void }> = ({ item, active, onClick }) => (
  <ButtonBase
    data-testid={`nav-${item.path.slice(1)}`}
    onClick={onClick}
    aria-current={active ? 'page' : undefined}
    sx={{
      width: '100%',
      justifyContent: 'flex-start',
      gap: 1.5,
      px: 1.5,
      py: 1,
      borderRadius: 1,
      position: 'relative',
      color: active ? tokens.white : tokens.paperOnInk,
      bgcolor: active ? alpha(tokens.white, 0.08) : 'transparent',
      fontFamily: fonts.body,
      fontSize: '0.875rem',
      fontWeight: active ? 600 : 500,
      transition: 'background-color 120ms, color 120ms',
      '&:hover': { bgcolor: alpha(tokens.white, 0.06), color: tokens.white },
      '&.Mui-focusVisible': { outline: `2px solid ${tokens.threadOnInk}`, outlineOffset: 1 },
      // A short thread mark on the left edge shows where you are
      '&::before': active
        ? { content: '""', position: 'absolute', left: -12, top: 8, bottom: 8, width: 3, borderRadius: 2, bgcolor: tokens.threadOnInk }
        : {},
    }}
  >
    <Box sx={{ display: 'flex', color: active ? tokens.threadOnInk : 'inherit' }}>{item.icon}</Box>
    {item.text}
  </ButtonBase>
);

const Layout: React.FC = () => {
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up('md'));
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, profile } = useAuth();
  const visibleGroups = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.roles || hasRole(profile, i.roles)) }))
    .filter((g) => g.items.length > 0);

  const go = (path: string) => {
    navigate(path);
    setOpen(false);
  };

  const handleLogout = async () => {
    await signOut(auth);
    navigate('/login', { replace: true });
  };

  const name = user?.displayName || profile?.name || 'Signed in';
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  const current = Object.keys(titles).find((p) => isActive(location.pathname, p));

  const sidebar = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.ink, color: tokens.paper }}>
      <Box sx={{ px: 3, pt: 3, pb: 2.5, display: 'flex', alignItems: 'center', gap: 1.25 }}>
        <Rosette size={30} color={tokens.threadOnInk} />
        <Typography sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.125rem', letterSpacing: '-0.01em', color: tokens.white }}>
          MuleGraph
        </Typography>
      </Box>

      <Box component="nav" aria-label="Main" sx={{ flex: 1, overflowY: 'auto', px: 1.5, pb: 2 }}>
        {visibleGroups.map((g) => (
          <Box key={g.name} sx={{ mt: 2 }}>
            <Typography sx={{ px: 1.5, mb: 0.75, fontSize: '0.75rem', fontWeight: 500, color: alpha(tokens.paper, 0.5) }}>{g.name}</Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
              {g.items.map((item) => (
                <NavButton key={item.path} item={item} active={isActive(location.pathname, item.path)} onClick={() => go(item.path)} />
              ))}
            </Box>
          </Box>
        ))}
      </Box>

      <Box sx={{ px: 1.5, py: 1.5, borderTop: `1px solid ${tokens.ruleOnInk}`, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        <NavButton item={activityItem} active={isActive(location.pathname, activityItem.path)} onClick={() => go(activityItem.path)} />
        <NavButton item={settingsItem} active={isActive(location.pathname, settingsItem.path)} onClick={() => go(settingsItem.path)} />
        {profile?.role && (
          <ButtonBase
            data-testid="nav-user-manual" component="a" href={`/manual/${profile.role}.html`} target="_blank" rel="noopener"
            sx={{
              width: '100%', justifyContent: 'flex-start', gap: 1.5, px: 1.5, py: 1, borderRadius: 1, color: tokens.paperOnInk,
              fontFamily: fonts.body, fontSize: '0.875rem', fontWeight: 500, '&:hover': { bgcolor: alpha(tokens.white, 0.06), color: tokens.white },
              '&.Mui-focusVisible': { outline: `2px solid ${tokens.threadOnInk}`, outlineOffset: 1 },
            }}
          >
            <BookOpen size={18} />
            User manual
          </ButtonBase>
        )}
        <ButtonBase
          data-testid="nav-logout"
          onClick={handleLogout}
          sx={{
            width: '100%',
            justifyContent: 'flex-start',
            gap: 1.5,
            px: 1.5,
            py: 1,
            borderRadius: 1,
            color: tokens.sealOnInk,
            fontFamily: fonts.body,
            fontSize: '0.875rem',
            fontWeight: 500,
            '&:hover': { bgcolor: alpha(tokens.sealOnInk, 0.1) },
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
        variant={wide ? 'permanent' : 'temporary'}
        open={wide || open}
        onClose={() => setOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{
          width: wide ? drawerWidth : 0,
          flexShrink: 0,
          '& .MuiDrawer-paper': { width: drawerWidth, boxSizing: 'border-box', border: 'none', bgcolor: tokens.ink },
        }}
      >
        {sidebar}
      </Drawer>

      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, px: { xs: 2, sm: 3, lg: 5 }, pb: 6 }}>
        <Box
          component="header"
          className="no-print"
          sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2, mb: { xs: 2, md: 3 }, borderBottom: `1px solid ${tokens.rule}` }}
        >
          {!wide && (
            <IconButton aria-label="Open menu" onClick={() => setOpen(true)} edge="start">
              <Menu size={20} />
            </IconButton>
          )}
          <Typography sx={{ color: 'text.secondary', fontSize: '0.875rem', flex: 1, minWidth: 0 }} noWrap>
            {current ? titles[current] : ''}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ textAlign: 'right', minWidth: 0, display: { xs: 'none', sm: 'block' } }}>
              <Typography data-testid="topbar-user-name" variant="subtitle2" noWrap>
                {name}
              </Typography>
              <Typography data-testid="topbar-user-email" variant="caption" component="div" noWrap>
                {profile?.role && `${ROLE_NAMES[profile.role]} · `}{user?.email}
              </Typography>
            </Box>
            <Box
              aria-hidden
              sx={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                bgcolor: tokens.ink,
                color: tokens.white,
                fontFamily: fonts.display,
                fontWeight: 700,
                fontSize: '0.8125rem',
                flexShrink: 0,
              }}
            >
              {initials || 'A'}
            </Box>
          </Box>
        </Box>

        <Outlet />
      </Box>
    </Box>
  );
};

export default Layout;
