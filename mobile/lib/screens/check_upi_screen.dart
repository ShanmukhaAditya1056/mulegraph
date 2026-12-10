import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../services/api_service.dart';
import '../widgets/auth_ui.dart' show authFieldDecoration, authFieldText;
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';
import '../widgets/test_ids.dart';

/// "Check UPI" tab: look up a UPI ID or account ID in the payments data and
/// open what MuleGraph knows about it. Recent checks are kept on this phone.
class CheckUpiScreen extends StatefulWidget {
  const CheckUpiScreen({super.key});

  @override
  State<CheckUpiScreen> createState() => _CheckUpiScreenState();
}

class _CheckUpiScreenState extends State<CheckUpiScreen> {
  static const _recentKey = 'recent_checks';
  static const _maxRecent = 8;

  final _query = TextEditingController();
  bool _checking = false;
  String? _message;
  List<String> _recent = [];

  @override
  void initState() {
    super.initState();
    SharedPreferences.getInstance().then((p) {
      if (mounted) setState(() => _recent = p.getStringList(_recentKey) ?? []);
    });
  }

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  Future<void> _check([String? value]) async {
    final q = (value ?? _query.text).trim();
    if (q.isEmpty) {
      setState(() => _message = 'Enter a UPI ID or account ID.');
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _checking = true;
      _message = null;
    });
    try {
      final accountId = await ApiService().lookupAccount(q);
      await _remember(q);
      if (!mounted) return;
      setState(() => _checking = false);
      Navigator.push(context, MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: accountId)));
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _checking = false;
        _message = e is ApiException && e.statusCode == 404
            ? 'No payments found for "$q". Check the spelling; UPI IDs look like name@okaxis.'
            : apiErrorText(e);
      });
    }
  }

  Future<void> _remember(String q) async {
    final next = [q, ..._recent.where((r) => r.toLowerCase() != q.toLowerCase())].take(_maxRecent).toList();
    setState(() => _recent = next);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList(_recentKey, next);
  }

  Future<void> _clearRecent() async {
    setState(() => _recent = []);
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_recentKey);
  }

  @override
  Widget build(BuildContext context) {
    return MgPage(
      title: 'Check a UPI ID',
      subtitle: 'See who paid an account, who it paid, and whether it behaves like a mule.',
      header: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          testId('check_upi_query', TextField(
            controller: _query,
            style: authFieldText,
            autocorrect: false,
            keyboardType: TextInputType.emailAddress, // shows @ on the keyboard
            textInputAction: TextInputAction.search,
            onSubmitted: (_) => _check(),
            decoration: authFieldDecoration(hint: 'name@okaxis or account ID', icon: Icons.search),
          )),
          const SizedBox(height: 12),
          testId('check_upi_check', SizedBox(
            height: 52,
            child: FilledButton(
              onPressed: _checking ? null : _check,
              style: FilledButton.styleFrom(
                backgroundColor: Colors.white,
                foregroundColor: MgColors.ink,
                disabledBackgroundColor: Colors.white.withValues(alpha: 0.6),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
              child: _checking
                  ? const SizedBox(
                      width: 20, height: 20, child: CircularProgressIndicator(color: MgColors.ink, strokeWidth: 2))
                  : Text('Check', style: mgDisplay(15)),
            ),
          )),
        ],
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_message != null) ...[
            testId('check_upi_message', Text(_message!, style: mgBody(15, MgColors.ink))),
            const SizedBox(height: 24),
          ],
          if (_recent.isEmpty)
            testId('check_upi_empty', Text(
              'Enter a UPI ID such as name@okaxis, or an account ID from a case or alert. '
              'Accounts you check are listed here.',
              style: mgBody(14),
            ))
          else ...[
            Row(
              children: [
                Expanded(child: Text('Recent checks', style: mgDisplay(19))),
                testId('check_upi_clear', TextButton(
                  onPressed: _clearRecent,
                  style: TextButton.styleFrom(foregroundColor: MgColors.slate),
                  child: const Text('Clear'),
                )),
              ],
            ),
            const SizedBox(height: 8),
            MgPanel(children: [
              for (final (i, r) in _recent.indexed)
                testId('check_upi_recent_$i', InkWell(
                  onTap: _checking
                      ? null
                      : () {
                          _query.text = r;
                          _check(r);
                        },
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 14, 10, 14),
                    child: Row(
                      children: [
                        const Icon(Icons.history, size: 18, color: MgColors.slate),
                        const SizedBox(width: 12),
                        Expanded(child: Text(r, maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(14))),
                        const Icon(Icons.chevron_right, color: MgColors.slate, size: 20),
                      ],
                    ),
                  ),
                )),
            ]),
          ],
        ],
      ),
    );
  }
}
