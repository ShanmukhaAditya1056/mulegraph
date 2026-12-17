import React, { useState, useEffect } from 'react';
import {
  Box, Card, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TablePagination, TextField, InputAdornment, IconButton, Tooltip
} from '@mui/material';
import { Search, Download } from 'lucide-react';
import { tokens, monoText } from '../theme';
import { PageHeader, RiskChip } from '../components/ui';
import axios from 'axios';
import { API_ORIGIN } from '../lib/api';

const Transactions: React.FC = () => {
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(0); // MUI pagination is 0-indexed
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchInput, setSearchInput] = useState(''); // Debounced state

  // Debounce search input
  useEffect(() => {
    if (searchInput === searchQuery) return;
    const timer = setTimeout(() => {
      setSearchQuery(searchInput);
      setPage(0); // Reset to first page on search
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput, searchQuery]);

  const fetchTransactions = async () => {
    setLoading(true);
    try {
      // API expects 1-indexed page
      const res = await axios.get(`${API_ORIGIN}/api/transactions`, {
        params: {
          page: page + 1,
          limit: rowsPerPage,
          search: searchQuery
        },
        withCredentials: true
      });
      setTransactions(res.data.transactions);
      setTotalRows(res.data.total);
    } catch (err) {
      console.error('Failed to fetch transactions:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTransactions();
  }, [page, rowsPerPage, searchQuery]);

  const handleChangePage = (_event: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event: React.ChangeEvent<HTMLInputElement>) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const getRiskChip = (risk: string) => {
    if (risk === 'High') return <RiskChip level="High" label="High Risk" />;
    if (risk === 'Medium') return <RiskChip level="Medium" label="Medium Risk" />;
    return <RiskChip level="Low" label="Low Risk" />;
  };

  /** Downloads the payments currently listed as a CSV file. */
  const downloadCsv = () => {
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['transaction_id', 'timestamp', 'sender_id', 'receiver_id', 'amount', 'risk_level'];
    const rows = transactions.map((tx) => header.map((k) => cell(tx[k])).join(','));
    const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mulegraph-payments-page-${page + 1}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const iconButton = { border: `1px solid ${tokens.rule}`, bgcolor: tokens.sheet, width: 40, height: 40 };

  return (
    <Box>
      <PageHeader
        title="Transactions"
        description="Every recorded payment, newest first. Payments scored as they arrived show the risk of the riskier account; older ones show a band by amount only, marked by amount."
        actions={
          <>
            <TextField
              size="small"
              placeholder="Search TXN ID or Accounts..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              sx={{ width: { xs: '100%', sm: 300 } }}
              slotProps={{
                htmlInput: { 'data-testid': 'transactions-search' },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <Search size={16} color={tokens.muted} />
                    </InputAdornment>
                  )
                }
              }}
            />
            <Tooltip title="Download the listed payments (CSV)">
              <IconButton data-testid="transactions-download-button" aria-label="Download the listed payments (CSV)" onClick={downloadCsv} sx={iconButton}><Download size={17} /></IconButton>
            </Tooltip>
          </>
        }
      />

      <Card>
        <TableContainer sx={{ maxHeight: '70vh' }}>
          <Table stickyHeader data-testid="transactions-table" sx={{ minWidth: 760 }} aria-label="transactions table">
            <TableHead>
              <TableRow>
                <TableCell sx={{ pl: 2.5 }}>Transaction ID</TableCell>
                <TableCell>Date & Time</TableCell>
                <TableCell>Sender Account</TableCell>
                <TableCell>Receiver Account</TableCell>
                <TableCell align="right">Amount (INR)</TableCell>
                <TableCell sx={{ pr: 2.5 }}>Risk</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {loading ? (
                <TableRow data-testid="transactions-loading">
                  <TableCell colSpan={6} align="center" sx={{ py: 6, color: 'text.secondary' }}>Loading transactions...</TableCell>
                </TableRow>
              ) : transactions.length === 0 ? (
                <TableRow data-testid="transactions-empty">
                  <TableCell colSpan={6} align="center" sx={{ py: 6, color: 'text.secondary' }}>No transactions found for "{searchQuery}"</TableCell>
                </TableRow>
              ) : (
                transactions.map((tx) => (
                  <TableRow key={tx.transaction_id} data-testid={`transactions-row-${tx.transaction_id}`} hover>
                    <TableCell data-testid={`transactions-cell-id-${tx.transaction_id}`} sx={{ ...monoText, pl: 2.5, fontSize: '0.8125rem' }}>{tx.transaction_id}</TableCell>
                    <TableCell data-testid={`transactions-cell-time-${tx.transaction_id}`} sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{new Date(tx.timestamp).toLocaleString()}</TableCell>
                    <TableCell data-testid={`transactions-cell-sender-${tx.transaction_id}`} sx={{ ...monoText, fontSize: '0.8125rem' }}>{tx.sender_id}</TableCell>
                    <TableCell data-testid={`transactions-cell-receiver-${tx.transaction_id}`} sx={{ ...monoText, fontSize: '0.8125rem' }}>{tx.receiver_id}</TableCell>
                    <TableCell data-testid={`transactions-cell-amount-${tx.transaction_id}`} align="right" sx={{ ...monoText, fontWeight: 600, whiteSpace: 'nowrap' }}>₹{parseFloat(tx.amount).toLocaleString()}</TableCell>
                    <TableCell data-testid={`transactions-cell-risk-${tx.transaction_id}`} sx={{ pr: 2.5 }}>{getRiskChip(tx.risk_level)}{tx.scored === false && <Box component="span" sx={{ ml: 1, fontSize: '0.75rem', color: 'text.secondary' }}>by amount</Box>}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          data-testid="transactions-pagination"
          component="div"
          count={totalRows}
          page={page}
          onPageChange={handleChangePage}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={handleChangeRowsPerPage}
          rowsPerPageOptions={[10, 20, 50]}
        />
      </Card>
    </Box>
  );
};

export default Transactions;
