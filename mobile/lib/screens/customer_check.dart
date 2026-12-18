import 'package:flutter/material.dart';

import '../services/api_service.dart';
import '../widgets/auth_ui.dart' show AuthFieldLabel, authFieldDecoration, authFieldText;
import '../widgets/customer_ui.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';

const _titles = {'none': 'No known risk', 'caution': 'Be careful', 'high-risk': 'High risk'};

/// The payer warning: what the bank would show before a payment. It never shows a score or a reason.
class CustomerCheckView extends StatefulWidget {
  const CustomerCheckView({super.key, required this.phoneVerified, required this.onNeedPhone});
  final bool phoneVerified;
  final VoidCallback onNeedPhone;

  @override
  State<CustomerCheckView> createState() => _CustomerCheckViewState();
}

class _CustomerCheckViewState extends State<CustomerCheckView> {
  final _upi = TextEditingController();
  Map<String, dynamic>? _answer;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _upi.dispose();
    super.dispose();
  }

  Future<void> _check() async {
    setState(() {
      _busy = true;
      _answer = null;
      _error = null;
    });
    try {
      final answer = await ApiService().customerRecipientCheck(_upi.text.trim());
      if (mounted) setState(() => _answer = answer);
    } catch (e) {
      if (mounted) setState(() => _error = apiErrorText(e));
    }
    if (mounted) setState(() => _busy = false);
  }

  Widget _result(Map<String, dynamic> answer) {
    // Green never says "safe": "no known risk" is all the check can claim.
    final (color, icon) = switch (answer['result']) {
      'none' => (MgColors.verdigris, Icons.shield_outlined),
      'caution' => (MgColors.ochre, Icons.warning_amber_rounded),
      _ => (MgColors.seal, Icons.gpp_maybe_outlined),
    };
    return testId('check_result_${answer['result']}', Container(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 24),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(14), border: Border.all(color: color, width: 1.5)),
      child: Column(children: [
        Container(
          width: 64,
          height: 64,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          child: Icon(icon, size: 34, color: Colors.white),
        ),
        const SizedBox(height: 14),
        Text(_titles[answer['result']] ?? 'Be careful', style: mgDisplay(24, color)),
        const SizedBox(height: 8),
        Text(answer['advice'].toString(), textAlign: TextAlign.center, style: mgBody(15, MgColors.ink)),
      ]),
    ));
  }

  @override
  Widget build(BuildContext context) => MgPage(
        title: 'Check before you pay',
        measureBody: false,
        body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          CustomerSection(title: 'Who are you paying?', children: [
            if (!widget.phoneVerified)
              MgButton(label: 'Verify your mobile number first', semanticsId: 'check_verify_phone', onPressed: widget.onNeedPhone)
            else ...[
              const AuthFieldLabel('UPI ID'),
              testId('input_check_upi', TextField(
                controller: _upi,
                style: authFieldText,
                autocorrect: false,
                keyboardType: TextInputType.emailAddress,
                decoration: authFieldDecoration(hint: 'name@bank', icon: Icons.alternate_email),
                onChanged: (_) => setState(() {}),
              )),
              const SizedBox(height: 14),
              MgButton(label: 'Check', icon: Icons.search, semanticsId: 'check_submit', loading: _busy, onPressed: _upi.text.contains('@') ? _check : null),
              const SizedBox(height: 10),
              Text('No money moves here.', textAlign: TextAlign.center, style: mgBody(12)),
            ],
          ]),
          if (_error != null) testId('check_error', Text(_error!, style: mgBody(14, MgColors.ink))),
          if (_answer != null) _result(_answer!),
        ]),
      );
}
