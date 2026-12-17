import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/api_service.dart';
import '../services/live_alerts.dart';
import '../widgets/auth_ui.dart' show AuthErrorBox, AuthFieldLabel, authFieldDecoration, authFieldText;
import '../widgets/mg_ui.dart';
import 'case_details_screen.dart';
import '../widgets/test_ids.dart';

/// Opens a case. Saves exactly what the investigator entered; the case appears
/// under "My cases" on the web and on every signed-in phone straight away.
class ReportIncidentScreen extends StatefulWidget {
  const ReportIncidentScreen({super.key, this.suspectAccountId});

  /// Pre-fills the suspect when the case is opened from an account.
  final String? suspectAccountId;

  @override
  State<ReportIncidentScreen> createState() => _ReportIncidentScreenState();
}

class _ReportIncidentScreenState extends State<ReportIncidentScreen> {
  static const _types = ['Money mule', 'UPI fraud', 'Phishing', 'Identity theft', 'Other'];

  final _formKey = GlobalKey<FormState>();
  late final _suspect = TextEditingController(text: widget.suspectAccountId ?? '');
  final _amount = TextEditingController();
  final _details = TextEditingController();
  String _type = _types.first;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _suspect.dispose();
    _amount.dispose();
    _details.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    FocusScope.of(context).unfocus();
    if (!_formKey.currentState!.validate()) return;
    if (FirebaseAuth.instance.currentUser == null) {
      setState(() => _error = 'Sign in to open a case.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final api = ApiService();
    try {
      // A UPI ID is saved as the account it belongs to, so the case links to the account.
      var suspect = _suspect.text.trim();
      try {
        suspect = await api.lookupAccount(suspect);
      } on ApiException catch (e) {
        if (e.statusCode != 404) rethrow; // unknown to the payments data: keep what was typed
      }
      final created = await api.createIncident({
        'user_id': suspect,
        'incident_type': _type,
        'description': _details.text.trim(),
        'reported_amount': double.parse(_amount.text.replaceAll(',', '')),
      });
      final caseId = created['case_id'].toString();
      LiveAlerts.instance.ownCaseOpened(caseId);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Case $caseId opened')));
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => CaseDetailsScreen(caseId: caseId)));
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e is ApiException && e.statusCode == 401
            ? 'Your sign-in has expired. Sign in again, then open the case.'
            : apiErrorText(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return MgPage(
      title: 'Open a case',
      titleId: 'report_title',
      backId: 'report_back',
      subtitle: 'Record a suspect account and what happened.',
      bottomBar: SafeArea(
        top: false,
        child: Container(
          color: MgColors.paper,
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
          child: MgButton(label: 'Open case', semanticsId: 'report_open_case', loading: _saving, onPressed: _submit),
        ),
      ),
      body: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const AuthFieldLabel('Suspect account or UPI ID'),
            testId('report_suspect', TextFormField(
              controller: _suspect,
              style: authFieldText,
              textInputAction: TextInputAction.next,
              autocorrect: false,
              decoration: authFieldDecoration(hint: 'e.g. 4d169b17 or name@okaxis', icon: Icons.account_balance_outlined),
              validator: (v) => (v == null || v.trim().isEmpty) ? 'Enter the account or UPI ID.' : null,
            )),
            const SizedBox(height: 20),
            const AuthFieldLabel('What happened'),
            MgSegmented<String>(
              options: [for (final t in _types) (t, t)],
              selected: _type,
              onChanged: (t) => setState(() => _type = t),
              semanticsIdOf: (t) => 'report_type_${t.toLowerCase().replaceAll(' ', '_')}',
            ),
            const SizedBox(height: 20),
            const AuthFieldLabel('Amount involved'),
            testId('report_amount', TextFormField(
              controller: _amount,
              style: authFieldText,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
              textInputAction: TextInputAction.next,
              decoration: authFieldDecoration(hint: 'e.g. 50000', icon: Icons.currency_rupee),
              validator: (v) {
                final n = double.tryParse((v ?? '').replaceAll(',', ''));
                if (n == null) return 'Enter the amount in rupees.';
                if (n <= 0) return 'The amount must be more than zero.';
                return null;
              },
            )),
            const SizedBox(height: 20),
            const AuthFieldLabel('Details (optional)'),
            testId('report_details', TextFormField(
              controller: _details,
              style: authFieldText,
              minLines: 3,
              maxLines: 6,
              maxLength: 1000,
              textCapitalization: TextCapitalization.sentences,
              decoration: authFieldDecoration(hint: 'How the money moved, who reported it, reference numbers'),
            )),
            if (_error != null) ...[
              const SizedBox(height: 8),
              AuthErrorBox(_error!, semanticsId: 'report_error'),
            ],
          ],
        ),
      ),
    );
  }
}
