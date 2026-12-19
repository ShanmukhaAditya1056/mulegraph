import 'package:flutter/material.dart';

import '../services/access.dart';
import '../services/api_service.dart';
import 'oversight_views.dart';
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';
import 'case_details_screen.dart';
import '../widgets/test_ids.dart';

/// Everything the signed-in investigator has done, newest first. The server
/// records it; nobody can edit or delete an entry.
class ActivityScreen extends StatefulWidget {
  const ActivityScreen({super.key});

  @override
  State<ActivityScreen> createState() => _ActivityScreenState();
}

class _ActivityScreenState extends State<ActivityScreen> {
  static const _pageSize = 30;
  final _entries = <Map<String, dynamic>>[];
  int _total = 0;
  bool _loading = true;
  bool _loadingMore = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await ApiService().fetchActivity(limit: _pageSize);
      if (!mounted) return;
      setState(() {
        _entries
          ..clear()
          ..addAll((page['entries'] as List).cast<Map<String, dynamic>>());
        _total = (page['total'] as num).toInt();
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e;
          _loading = false;
        });
      }
    }
  }

  Future<void> _loadMore() async {
    setState(() => _loadingMore = true);
    try {
      final page = await ApiService().fetchActivity(offset: _entries.length, limit: _pageSize);
      if (!mounted) return;
      setState(() {
        _entries.addAll((page['entries'] as List).cast<Map<String, dynamic>>());
        _total = (page['total'] as num).toInt();
      });
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(apiErrorText(e))));
    }
    if (mounted) setState(() => _loadingMore = false);
  }

  @override
  Widget build(BuildContext context) {
    return MgPage(
      title: 'Your activity',
      titleId: 'activity_title',
      backId: 'activity_back',
      subtitle: _loading ? null : '${formatCount(_total)} entries, kept by the server',
      onRefresh: _load,
      body: MyAccess.instance.isSupervisor
          ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [const AccessReportSection(), _body()])
          : _body(),
    );
  }

  Widget _body() {
    if (_loading) return const MgSkeleton(rows: 6);
    if (_error != null) return MgMessage.error(_error!, onRetry: _load, semanticsId: 'activity_error');
    if (_entries.isEmpty) {
      return const MgMessage(
        icon: Icons.history,
        title: 'Nothing yet',
        body: 'Accounts you open, searches and cases show up here.',
        semanticsId: 'activity_empty',
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        MgPanel(children: [for (final (i, e) in _entries.indexed) ActivityRow(e, semanticsId: 'activity_row_$i')]),
        if (_entries.length < _total) ...[
          const SizedBox(height: 16),
          MgButton(
              label: 'Show older',
              semanticsId: 'activity_show_older',
              secondary: true,
              loading: _loadingMore,
              onPressed: _loadMore),
        ],
      ],
    );
  }
}

/// One activity entry: what happened, where, and when. Accounts and cases open on tap.
class ActivityRow extends StatelessWidget {
  const ActivityRow(this.entry, {super.key, this.semanticsId});
  final Map<String, dynamic> entry;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) {
    final action = entry['action'] as String? ?? '';
    final target = entry['target'] as String?;
    final at = parseTime(entry['at']);
    final client = switch (entry['client']) {
      'android' => 'Phone',
      'web' => 'Web',
      _ => null,
    };
    final (IconData icon, String text) = switch (action) {
      'view_account' => (Icons.account_balance_wallet_outlined, 'Viewed account $target'),
      'search' => (Icons.search, 'Searched accounts for "$target"'),
      'check_upi' => (Icons.alternate_email, 'Checked UPI ID $target'),
      'search_payments' => (Icons.receipt_long_outlined, 'Searched payments for "$target"'),
      'open_case' => (Icons.create_new_folder_outlined, 'Opened case $target'),
      'promote_model' => (Icons.swap_horiz, 'Made $target the live model'),
      'view_case' => (Icons.folder_open_outlined, 'Viewed case $target'),
      'share_report' => (Icons.ios_share, 'Shared the report on $target'),
      'sign_in' => (Icons.login, 'Signed in'),
      _ => (Icons.history, action),
    };
    final Widget? destination = target == null
        ? null
        : switch (action) {
            'view_account' || 'share_report' => AccountInvestigationScreen(accountId: target),
            'open_case' || 'view_case' => CaseDetailsScreen(caseId: target),
            _ => null,
          };
    final meta = [if (at != null) relativeTime(at), ?client].join(', ');
    return testId(semanticsId, InkWell(
      onTap: destination == null ? null : () => Navigator.push(context, MaterialPageRoute(builder: (_) => destination)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 13, 16, 13),
        child: Row(
          children: [
            Icon(icon, size: 20, color: MgColors.slate),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    text,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600),
                  ),
                  if (meta.isNotEmpty) ...[const SizedBox(height: 2), Text(meta, style: mgBody(13))],
                ],
              ),
            ),
          ],
        ),
      ),
    ));
  }
}
