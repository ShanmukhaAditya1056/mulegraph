import 'dart:async';
import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/auth_ui.dart' show authFieldDecoration, authFieldText;
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';
import '../widgets/test_ids.dart';

/// "Mule rings" tab: every account ranked by its suspect score (0-100), with the
/// reasons behind it. Search by account ID or UPI ID, filter by risk level.
class GraphScreen extends StatefulWidget {
  const GraphScreen({super.key});

  @override
  State<GraphScreen> createState() => _GraphScreenState();
}

class _GraphScreenState extends State<GraphScreen> {
  static const _pageSize = 30;

  final _api = ApiService();
  final _query = TextEditingController();
  Timer? _debounce;

  String? _tier; // null = all
  List<Map<String, dynamic>>? _accounts;
  int _total = 0;
  Map<String, int> _counts = const {};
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

  void _setTier(String? tier) {
    if (tier == _tier) return;
    setState(() => _tier = tier);
    _load();
  }

  Future<void> _load() async {
    final request = ++_request;
    setState(() {
      _error = null;
      _accounts = null;
    });
    try {
      final data = await _api.searchAccounts(query: _query.text.trim(), tier: _tier, limit: _pageSize);
      if (!mounted || request != _request) return;
      setState(() {
        _accounts = (data['accounts'] as List).cast<Map<String, dynamic>>();
        _total = (data['total'] as num).toInt();
        _counts = (data['counts'] as Map).map((k, v) => MapEntry(k.toString(), (v as num).toInt()));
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
      final data = await _api.searchAccounts(
        query: _query.text.trim(),
        tier: _tier,
        offset: _accounts!.length,
        limit: _pageSize,
      );
      if (!mounted || request != _request) return;
      setState(() {
        _accounts = [..._accounts!, ...(data['accounts'] as List).cast<Map<String, dynamic>>()];
        _loadingMore = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loadingMore = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(apiErrorText(e))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final high = _counts['high'];
    final all = _counts.values.fold(0, (a, b) => a + b);
    final searching = _query.text.trim().isNotEmpty;
    return MgPage(
      title: 'Mule rings',
      subtitle: 'Every account, ranked by how much it behaves like a mule. Search or tap one to investigate.',
      onRefresh: _load,
      header: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          testId('graph_search', TextField(
            controller: _query,
            style: authFieldText,
            autocorrect: false,
            keyboardType: TextInputType.emailAddress, // shows @ on the keyboard
            textInputAction: TextInputAction.search,
            onChanged: _onQueryChanged,
            onSubmitted: (_) {
              _debounce?.cancel();
              _load();
            },
            decoration: authFieldDecoration(hint: 'Account ID or UPI ID', icon: Icons.search),
          )),
          if (high != null) ...[
            const SizedBox(height: 14),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  margin: const EdgeInsets.only(top: 7),
                  width: 8,
                  height: 8,
                  decoration: const BoxDecoration(color: MgColors.sealOnInk, shape: BoxShape.circle),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: testId('graph_summary', Text(
                    '${formatCount(high)} high-risk account${high == 1 ? '' : 's'} out of ${formatCount(all)}'
                    '${searching ? ' matching' : ''}',
                    style: mgBody(14, Colors.white),
                  )),
                ),
              ],
            ),
          ],
        ],
      ),
      body: _buildBody(searching),
    );
  }

  Widget _buildBody(bool searching) {
    final accounts = _accounts;
    String chip(String label, String key) => _counts.isEmpty ? label : '$label ${formatCount(_counts[key] ?? 0)}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        MgSegmented<String?>(
          options: [(null, 'All'), ('high', chip('High', 'high')), ('medium', chip('Medium', 'medium')), ('low', chip('Low', 'low'))],
          selected: _tier,
          onChanged: _setTier,
          semanticsIdOf: (tier) => 'graph_tier_${tier ?? 'all'}',
        ),
        const SizedBox(height: 16),
        if (_error != null && accounts == null)
          MgMessage.error(_error!, onRetry: _load, semanticsId: 'graph_error')
        else if (accounts == null)
          const MgSkeleton(rows: 5)
        else if (accounts.isEmpty)
          MgMessage(
            icon: Icons.search_off,
            title: searching ? 'No accounts match' : 'No accounts here',
            body: searching
                ? 'Nothing matches "${_query.text.trim()}"${_tier == null ? '' : ' at this risk level'}. '
                    'Try part of an account ID, or a UPI ID like name@okaxis.'
                : 'No accounts at this risk level yet.',
            semanticsId: 'graph_empty',
          )
        else ...[
          MgPanel(children: [
            for (final a in accounts)
              testId('graph_row_${a['accountId']}', _AccountRow(
                account: a,
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: a['accountId'].toString())),
                ),
              )),
          ]),
          const SizedBox(height: 12),
          testId('graph_showing', Text('Showing ${formatCount(accounts.length)} of ${formatCount(_total)}', style: mgBody(13))),
          if (accounts.length < _total) ...[
            const SizedBox(height: 12),
            MgButton(
              label: 'Show more',
              semanticsId: 'graph_show_more',
              secondary: true,
              loading: _loadingMore,
              onPressed: _loadingMore ? null : _loadMore,
            ),
          ],
          const SizedBox(height: 20),
          Text(
            'How the score works: half comes from rules (many senders, paying out most of what comes in, '
            'sending money on within an hour, bursts of payments) and half from a Random Forest model '
            'trained on synthetic data, so treat it as a lead, not a verdict. High is 70 or more. '
            'Scores update every 5 minutes.',
            style: mgBody(13),
          ),
        ],
      ],
    );
  }
}

class _AccountRow extends StatelessWidget {
  const _AccountRow({required this.account, required this.onTap});
  final Map<String, dynamic> account;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final reasons = ((account['reasons'] as List?) ?? const []).map((r) => r.toString()).toList();
    final upi = account['upiId'] as String?;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            MgScoreBadge(score: (account['score'] as num).toInt(), tier: account['tier'].toString()),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(account['accountId'].toString(), maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(15)),
                  if (upi != null)
                    Text(upi, maxLines: 1, overflow: TextOverflow.ellipsis, style: mgBody(13)),
                  const SizedBox(height: 4),
                  Text(
                    reasons.isEmpty ? 'Nothing unusual found' : reasons.take(2).join('\n'),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: mgBody(13, MgColors.ink),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 4),
            const Padding(
              padding: EdgeInsets.only(top: 12),
              child: Icon(Icons.chevron_right, color: MgColors.slate, size: 20),
            ),
          ],
        ),
      ),
    );
  }
}
