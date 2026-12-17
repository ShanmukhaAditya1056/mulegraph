import React, { useState, useEffect } from 'react';
import {
  Box, Card, Button, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, InputAdornment, TextField, TablePagination, Menu, MenuItem, Dialog, DialogTitle, DialogContent, DialogActions, ToggleButton, ToggleButtonGroup, Alert
} from '@mui/material';
import { Search, Filter, Eye, AlertCircle, Plus, ChevronDown } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { PageHeader, RiskChip, Tag } from '../components/ui';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { API_ORIGIN, connectSocket } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { CASE_WORKERS, hasRole } from '../lib/roles';

const statusTone = (status: string): 'thread' | 'ochre' | 'verdigris' | 'ink' => {
  switch ((status || '').toLowerCase()) {
    case 'new': case 'triage': return 'thread';
    case 'investigating': case 'escalated': case 'action_pending': return 'ochre';
    case 'action_taken': case 'closed': return 'verdigris';
    default: return 'ink';
  }
};

const Cases: React.FC = () => {
  const navigate = useNavigate();
  const canCreate = hasRole(useAuth().profile, CASE_WORKERS);
  
  const [cases, setCases] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchInput, setSearchInput] = useState('');

  // Filters State
  const [scope, setScope] = useState<'all' | 'mine'>('all');
  const [statusFilter, setStatusFilter] = useState('All');
  const [riskFilter, setRiskFilter] = useState('All');
  
  // Menu anchors
  const [statusAnchor, setStatusAnchor] = useState<null | HTMLElement>(null);
  const [riskAnchor, setRiskAnchor] = useState<null | HTMLElement>(null);

  // Dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [newCase, setNewCase] = useState({ user_id: '', incident_type: '', description: '', reported_amount: '' });
  const [createError, setCreateError] = useState<string | null>(null);
  // Bumped when any device creates a case, so the list reloads live.
  const [liveTick, setLiveTick] = useState(0);

  useEffect(() => {
    const socket = connectSocket();
    socket.on('case_created', () => setLiveTick((t) => t + 1));
    return () => { socket.disconnect(); };
  }, []);

  useEffect(() => {
    if (searchInput === searchQuery) return;
    const timer = setTimeout(() => {
      setSearchQuery(searchInput);
      setPage(0);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput, searchQuery]);

  const fetchCases = async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${API_ORIGIN}/api/incidents`, {
        params: {
          page: page + 1,
          limit: rowsPerPage,
          search: searchQuery,
          status: statusFilter,
          risk: riskFilter,
          mine: scope === 'mine' ? 'true' : undefined
        },
        withCredentials: true
      });
      setCases(res.data.cases);
      setTotalRows(res.data.total);
    } catch (err) {
      console.error('Failed to fetch cases:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCases();
  }, [page, rowsPerPage, searchQuery, statusFilter, riskFilter, scope, liveTick]);

  const handleCreateCase = async () => {
    setCreateError(null);
    try {
      await axios.post(`${API_ORIGIN}/api/incidents`, newCase, { withCredentials: true });
      setCreateOpen(false);
      setNewCase({ user_id: '', incident_type: '', description: '', reported_amount: '' });
      fetchCases();
    } catch (err: any) {
      console.error('Failed to create case', err);
      setCreateError(
        err?.response?.status === 401
          ? 'Your sign-in has expired. Sign in again, then create the case.'
          : "Couldn't create the case. Check the details and try again."
      );
    }
  };

  return (
    <Box>
      <PageHeader
        title="Incident cases"
        description="Fraud cases opened by investigators. The amount band comes from the reported amount, not the model."
        actions={canCreate &&
          <Button data-testid="cases-create-button" variant="contained" color="primary" startIcon={<Plus size={18} />} onClick={() => setCreateOpen(true)}>
            Create Manual Case
          </Button>
        }
      />

      <Card>
        <Box sx={{ px: 2.5, py: 2, display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', borderBottom: `1px solid ${tokens.rule}` }}>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={scope}
            onChange={(_, v) => { if (v) { setScope(v); setPage(0); } }}
          >
            <ToggleButton data-testid="cases-scope-all" value="all" sx={{ px: 2 }}>All cases</ToggleButton>
            <ToggleButton data-testid="cases-scope-mine" value="mine" sx={{ px: 2 }}>My cases</ToggleButton>
          </ToggleButtonGroup>
          <TextField
            size="small"
            placeholder="Search case, suspect or type..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            sx={{ width: { xs: '100%', sm: 300 } }}
            slotProps={{
              htmlInput: { 'data-testid': 'cases-search' },
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Search size={16} color={tokens.muted} />
                  </InputAdornment>
                )
              }
            }}
          />
          <Box sx={{ flex: 1 }} />
          <Button
            data-testid="cases-status-filter"
            variant="outlined"
            startIcon={<Filter size={15} />}
            endIcon={<ChevronDown size={15} />}
            onClick={(e) => setStatusAnchor(e.currentTarget)}
          >
            {statusFilter === 'All' ? 'Filter Status' : statusFilter}
          </Button>
          <Menu anchorEl={statusAnchor} open={Boolean(statusAnchor)} onClose={() => setStatusAnchor(null)}>
            {['All', 'new', 'triage', 'investigating', 'escalated', 'action_pending', 'action_taken', 'closed'].map(st => (
              <MenuItem key={st} selected={st === statusFilter} data-testid={`cases-status-option-${st.replace(/_/g, '-')}`} onClick={() => { setStatusFilter(st); setStatusAnchor(null); setPage(0); }}>
                {st}
              </MenuItem>
            ))}
          </Menu>

          <Button
            data-testid="cases-risk-filter"
            variant="outlined"
            startIcon={<AlertCircle size={15} />}
            endIcon={<ChevronDown size={15} />}
            onClick={(e) => setRiskAnchor(e.currentTarget)}
          >
            {riskFilter === 'All' ? 'Amount Band' : riskFilter}
          </Button>
          <Menu anchorEl={riskAnchor} open={Boolean(riskAnchor)} onClose={() => setRiskAnchor(null)}>
            {['All', 'Critical', 'High', 'Medium', 'Low'].map(rk => (
              <MenuItem key={rk} selected={rk === riskFilter} data-testid={`cases-risk-option-${rk.toLowerCase()}`} onClick={() => { setRiskFilter(rk); setRiskAnchor(null); setPage(0); }}>
                {rk}
              </MenuItem>
            ))}
          </Menu>
        </Box>

        <TableContainer>
          <Table data-testid="cases-table" sx={{ minWidth: 900 }}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ pl: 2.5 }}>Case ID</TableCell>
                <TableCell>Suspect Account</TableCell>
                <TableCell>Incident Type</TableCell>
                <TableCell align="right">Reported Amount</TableCell>
                <TableCell>Date Filed</TableCell>
                <TableCell>Owner</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Amount Band</TableCell>
                <TableCell align="right" sx={{ pr: 2.5 }}>Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {loading ? (
                <TableRow data-testid="cases-loading">
                  <TableCell colSpan={9} align="center" sx={{ py: 6, color: 'text.secondary' }}>Loading cases...</TableCell>
                </TableRow>
              ) : cases.length === 0 ? (
                <TableRow data-testid="cases-empty">
                  <TableCell colSpan={9} align="center" sx={{ py: 6, color: 'text.secondary' }}>
                    {scope === 'mine' ? "You haven't opened any cases yet." : 'No cases found.'}
                  </TableCell>
                </TableRow>
              ) : (
                cases.map((row) => (
                  <TableRow hover key={row.case_id} data-testid={`cases-row-${row.case_id}`} sx={{ '&:last-child td': { border: 0 } }}>
                    <TableCell data-testid={`cases-cell-id-${row.case_id}`} sx={{ ...monoText, pl: 2.5, fontWeight: 600, fontSize: '0.8125rem' }}>{row.case_id}</TableCell>
                    <TableCell data-testid={`cases-cell-reporter-${row.case_id}`} sx={{ ...monoText, fontSize: '0.8125rem' }}>{row.user_id}</TableCell>
                    <TableCell data-testid={`cases-cell-type-${row.case_id}`}>{row.incident_type}</TableCell>
                    <TableCell data-testid={`cases-cell-amount-${row.case_id}`} align="right" sx={{ ...monoText, fontWeight: 600, whiteSpace: 'nowrap' }}>₹{parseFloat(row.reported_amount).toLocaleString()}</TableCell>
                    <TableCell sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{new Date(row.created_at).toLocaleDateString()}</TableCell>
                    <TableCell data-testid={`cases-cell-opened-by-${row.case_id}`} sx={{ color: row.created_by_name ? 'inherit' : 'text.secondary', fontStyle: row.created_by_name ? 'normal' : 'italic' }}>{row.owner_name ?? row.created_by_name ?? 'Unassigned'}</TableCell>
                    <TableCell>
                      <Tag testId={`cases-cell-status-${row.case_id}`} tone={statusTone(row.status)}>{String(row.status).replace('_', ' ')}{row.sla_breached ? ' · late' : ''}</Tag>
                    </TableCell>
                    <TableCell>
                      <RiskChip testId={`cases-cell-risk-${row.case_id}`} level={row.risk_level} />
                    </TableCell>
                    <TableCell align="right" sx={{ pr: 2.5 }}>
                      <Button
                        data-testid={`cases-review-${row.case_id}`}
                        variant="outlined"
                        size="small"
                        startIcon={<Eye size={14} />}
                        onClick={() => navigate(`/cases/${row.case_id}`)}
                      >
                        Open
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          data-testid="cases-pagination"
          component="div"
          count={totalRows}
          page={page}
          onPageChange={(_e, p) => setPage(p)}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }}
          rowsPerPageOptions={[10, 20, 50]}
        />
      </Card>

      {/* Create Case Dialog */}
      <Dialog data-testid="cases-create-dialog" open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Create Manual Case</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {createError && <Alert data-testid="cases-create-error" severity="error">{createError}</Alert>}
          <TextField label="Suspect account ID" fullWidth slotProps={{ htmlInput: { 'data-testid': 'cases-create-user-id' } }} value={newCase.user_id} onChange={(e) => setNewCase({...newCase, user_id: e.target.value})} />
          <TextField label="Incident Type" fullWidth slotProps={{ htmlInput: { 'data-testid': 'cases-create-incident-type' } }} value={newCase.incident_type} onChange={(e) => setNewCase({...newCase, incident_type: e.target.value})} />
          <TextField label="Description" fullWidth slotProps={{ htmlInput: { 'data-testid': 'cases-create-description' } }} multiline rows={3} value={newCase.description} onChange={(e) => setNewCase({...newCase, description: e.target.value})} />
          <TextField label="Reported Amount (₹)" fullWidth slotProps={{ htmlInput: { 'data-testid': 'cases-create-amount' } }} type="number" value={newCase.reported_amount} onChange={(e) => setNewCase({...newCase, reported_amount: e.target.value})} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, pt: 0 }}>
          <Button data-testid="cases-create-cancel" onClick={() => setCreateOpen(false)} sx={{ color: 'text.secondary' }}>Cancel</Button>
          <Button data-testid="cases-create-submit" variant="contained" onClick={handleCreateCase}>Create Case</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default Cases;
