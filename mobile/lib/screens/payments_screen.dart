import 'dart:async';
import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';
import '../services/api_service.dart';
import '../widgets/auth_ui.dart' show authFieldDecoration, authFieldText;
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';
import '../widgets/test_ids.dart';

/// Every payment, newest first, searchable by payment ID or account ID.
class PaymentsScreen extends StatefulWidget {
  const PaymentsScreen({super.key});

  @override
  State<PaymentsScreen> createState() => _PaymentsScreenState();
}

class _PaymentsScreenState extends State<PaymentsScreen> {
  final _api = ApiService();
  final _query = TextEditingController();
  Timer? _debounce;

  List<Map<String, dynamic>>? _payments;
  int _total = 0;
  int _page = 1;
  int _totalPages = 1;
  bool _loadingMore = false;
  Object? _error;
  int _request = 0; // ignores answers to searches that were replaced by newer ones

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _query.dispose();
    super.dispose();
  }

  void _onQueryChanged(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), _load);
  }

  Future<void> _load() async {
    final request = ++_request;
    setState(() {
      _error = null;
      _payments = null;
    });
    try {
      final data = await _api.fetchTransactions(search: _query.text.trim());
      if (!mounted || request != _request) return;
      setState(() {
        _payments = (data['transactions'] as List).cast<Map<String, dynamic>>();
        _total = (data['total'] as num).toInt();
        _page = 1;
        _totalPages = (data['totalPages'] as num).toInt();
      });
    } catch (e) {
      if (!mounted || request != _request) return;
      setState(() => _error = e);
    }
  }

  Future<void> _loadMore() async {
    final request = _request;
    setState(() => _loadingMore = true);
    try {
      final data = await _api.fetchTransactions(page: _page + 1, search: _query.text.trim());
      if (!mounted || request != _request) return;
      setState(() {
        _payments = [..._payments!, ...(data['transactions'] as List).cast<Map<String, dynamic>>()];
        _page++;
        _loadingMore = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loadingMore = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(apiErrorText(e))));
    }
  }

  /// Shares the payments on screen as CSV, same columns as the web Transactions export.
  Future<void> _exportCsv() async {
    final rows = _payments;
    if (rows == null || rows.isEmpty) return;
    String cell(Object? v) {
      final t = (v ?? '').toString();
      return t.contains(RegExp(r'[",\n]')) ? '"${t.replaceAll('"', '""')}"' : t;
    }
    const cols = ['transaction_id', 'timestamp', 'sender_id', 'receiver_id', 'amount', 'risk_level'];
    final lines = [cols.join(','), for (final r in rows) cols.map((c) => cell(r[c])).join(',')];
    await SharePlus.instance.share(ShareParams(text: lines.join('\n'), subject: 'payments.csv'));
  }

  void _openAccount(String id) {
    Navigator.pop(context);
    Navigator.push(context, MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: id)));
  }

  void _showPayment(Map<String, dynamic> tx) {
    final time = parseTime(tx['timestamp']);
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: MgColors.paper,
      showDragHandle: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(6))),
      builder: (context) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              testId('payment_sheet_amount', Text(formatRupees(toDouble(tx['amount'])), style: mgDisplay(28))),
              if (time != null) Text(dateTimeLabel(time), style: mgBody(14)),
              const SizedBox(height: 16),
              MgPanel(children: [
                MgFactRow('Payment ID', tx['transaction_id'].toString(), mono: true, semanticsId: 'payment_sheet_id'),
                MgFactRow('From', tx['sender_id'].toString(), mono: true, semanticsId: 'payment_sheet_from'),
                MgFactRow('To', tx['receiver_id'].toString(), mono: true, semanticsId: 'payment_sheet_to'),
                if (tx['upi_id'] != null)
                  MgFactRow('UPI ID', tx['upi_id'].toString(), mono: true, semanticsId: 'payment_sheet_upi'),
              ]),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: MgButton(
                      label: 'Open sender',
                      semanticsId: 'payment_sheet_open_sender',
                      secondary: true,
                      onPressed: () => _openAccount(tx['sender_id'].toString()),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: MgButton(
                        label: 'Open receiver',
                        semanticsId: 'payment_sheet_open_receiver',
                        onPressed: () => _openAccount(tx['receiver_id'].toString())),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = _payments;
    final searching = _query.text.trim().isNotEmpty;
    return MgPage(
      title: 'All payments',
      titleId: 'payments_title',
      backId: 'payments_back',
      subtitle: p == null
          ? 'Newest first. Tap a payment to open either account.'
          : searching
              ? '${formatCount(_total)} payment${_total == 1 ? '' : 's'} match'
              : '${formatCount(_total)} payments, newest first. Tap one to open either account.',
      onRefresh: _load,
      header: testId('payments_search', TextField(
        controller: _query,
        style: authFieldText,
        autocorrect: false,
        textInputAction: TextInputAction.search,
        onChanged: _onQueryChanged,
        onSubmitted: (_) {
          _debounce?.cancel();
          _load();
        },
        decoration: authFieldDecoration(hint: 'Payment ID or account ID', icon: Icons.search),
      )),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (p != null && p.isNotEmpty)
          Align(
            alignment: Alignment.centerRight,
            child: testId('payments_export', TextButton.icon(
              onPressed: _exportCsv,
              icon: const Icon(Icons.ios_share, size: 18),
              label: const Text('Share as CSV'),
            )),
          ),
        _buildBody(p, searching),
      ]),
    );
  }

  Widget _buildBody(List<Map<String, dynamic>>? payments, bool searching) {
    if (_error != null && payments == null) {
      return MgMessage.error(_error!, onRetry: _load, semanticsId: 'payments_error');
    }
    if (payments == null) return const MgSkeleton(rows: 6);
    if (payments.isEmpty) {
      return MgMessage(
        icon: Icons.search_off,
        title: searching ? 'No payments match' : 'No payments yet',
        body: searching
            ? 'Nothing matches "${_query.text.trim()}". Try part of an account ID or a payment ID such as TXN123.'
            : 'Payments appear here once they are recorded.',
        semanticsId: 'payments_empty',
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        MgPanel(children: [
          for (final t in payments)
            MgPaymentRow(tx: t, onTap: () => _showPayment(t), semanticsId: 'payment_row_${t['transaction_id']}'),
        ]),
        if (_page < _totalPages) ...[
          const SizedBox(height: 16),
          MgButton(
            label: 'Show more',
            semanticsId: 'payments_show_more',
            secondary: true,
            loading: _loadingMore,
            onPressed: _loadingMore ? null : _loadMore,
          ),
        ],
      ],
    );
  }
}
