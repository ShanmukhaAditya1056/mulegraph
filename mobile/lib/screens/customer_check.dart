import 'package:flutter/material.dart';

import '../services/api_service.dart';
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

  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.all(20), children: [
        Text('Check before you pay', style: mgDisplay(22)),
        const SizedBox(height: 6),
        Text('Enter the UPI ID you are about to pay. No money moves here.', style: mgBody(14)),
        const SizedBox(height: 16),
        if (!widget.phoneVerified)
          MgButton(label: 'Verify your mobile number first', semanticsId: 'check_verify_phone', onPressed: widget.onNeedPhone)
        else ...[
          testId('input_check_upi', TextField(
            controller: _upi,
            autocorrect: false,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'UPI ID', hintText: 'name@bank', border: OutlineInputBorder()),
            onChanged: (_) => setState(() {}),
          )),
          const SizedBox(height: 12),
          MgButton(label: 'Check', semanticsId: 'check_submit', loading: _busy, onPressed: _upi.text.contains('@') ? _check : null),
          if (_error != null) ...[const SizedBox(height: 16), testId('check_error', Text(_error!, style: mgBody(14, MgColors.ink)))],
          if (_answer != null) ...[
            const SizedBox(height: 16),
            testId('check_result_${_answer!['result']}', MgPanel(children: [
              Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(_titles[_answer!['result']] ?? 'Be careful', style: mgDisplay(18)),
                  const SizedBox(height: 6),
                  Text(_answer!['advice'].toString(), style: mgBody(15, MgColors.ink)),
                ]),
              ),
            ])),
          ],
        ],
      ]);
}
