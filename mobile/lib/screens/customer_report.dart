import 'dart:math';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';
import '../services/api_service.dart';
import '../theme.dart';
import '../widgets/auth_ui.dart' show AuthFieldLabel, authFieldDecoration, authFieldText;
import '../widgets/customer_ui.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';
import 'customer_more.dart';

const maxReportFiles = 3;
const maxReportFileBytes = 5 * 1024 * 1024;

/// Why a file cannot be attached, or null. The server checks the file's bytes again.
String? reportFileProblem(String name, int size) {
  final ext = name.contains('.') ? name.split('.').last.toLowerCase() : '';
  if (!const ['png', 'jpg', 'jpeg', 'pdf'].contains(ext)) return '$name: only PNG, JPEG or PDF files.';
  if (size == 0) return '$name: the file is empty.';
  if (size > maxReportFileBytes) return '$name: over 5 MB.';
  return null;
}

String _mimeOf(String name) {
  final ext = name.split('.').last.toLowerCase();
  return ext == 'pdf' ? 'application/pdf' : (ext == 'png' ? 'image/png' : 'image/jpeg');
}

/// A report can be sent when every needed answer is in, it is declared true, and the captcha is done.
bool reportReady({required Iterable<String?> answers, required bool declared, required String? captchaToken}) =>
    declared && captchaToken != null && answers.every((a) => a != null && a.trim().isNotEmpty);

/// What the customer sees for each status the server can send. Nothing internal is ever shown.
const reportStatusText = {
  'received': 'Received. Waiting for your bank',
  'verified': 'Verified by your bank',
  'not_accepted': 'Not accepted by your bank',
  'withdrawn': 'Withdrawn',
};

String _newKey() {
  final r = Random.secure();
  return List.generate(24, (_) => r.nextInt(16).toRadixString(16)).join();
}

class _Picked {
  _Picked(this.name, this.bytes);
  final String name;
  final List<int> bytes;
}

/// The one thing a customer does here: report a scam payment, once, and leave.
class CustomerReportView extends StatefulWidget {
  const CustomerReportView({super.key, required this.phoneVerified, required this.onNeedPhone, this.onFiled});
  final bool phoneVerified;
  final Future<void> Function() onNeedPhone;
  final VoidCallback? onFiled;

  @override
  State<CustomerReportView> createState() => _CustomerReportViewState();
}

class _CustomerReportViewState extends State<CustomerReportView> {
  final _utr = TextEditingController();
  final _amount = TextEditingController();
  final _sender = TextEditingController();
  final _receiver = TextEditingController();
  final _ncrp = TextEditingController();
  final _description = TextEditingController();
  List<dynamic> _banks = [];
  int? _bank;
  String? _scam;
  DateTime? _paidAt;
  bool _declared = false;
  String? _captcha;
  final List<_Picked> _files = [];
  final String _idem = _newKey();
  String? _error;
  bool _busy = false;
  String? _doneRef;
  bool _duplicate = false;
  List<_Picked> _failed = [];

  static const _scams = {
    'task_scam': 'Paid for online tasks or jobs',
    'investment': 'Investment or trading',
    'customer_care': 'Fake customer care',
    'loan_app': 'Loan app',
    'purchase_dispute': 'Online purchase',
    'other': 'Something else',
  };

  @override
  void initState() {
    super.initState();
    ApiService().customerBanks().then((b) {
      if (mounted) setState(() => _banks = b);
    }).catchError((Object e) {
      if (mounted) setState(() => _error = apiErrorText(e));
    });
  }

  bool get _ready => _bank != null && _scam != null && _paidAt != null && (double.tryParse(_amount.text) ?? 0) > 0 && _utr.text.trim().length >= 6 &&
      reportReady(answers: [_sender.text, _receiver.text], declared: _declared, captchaToken: _captcha);

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final d = await showDatePicker(context: context, initialDate: _paidAt ?? now, firstDate: now.subtract(const Duration(days: 365)), lastDate: now);
    if (d == null || !mounted) return;
    final t = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(_paidAt ?? now));
    if (t == null) return;
    setState(() => _paidAt = DateTime(d.year, d.month, d.day, t.hour, t.minute));
  }

  Future<void> _addFile() async {
    try {
      final f = await FilePicker.pickFile();
      if (f == null) return;
      final bad = reportFileProblem(f.name, await f.length() ?? 0) ?? (_files.length >= maxReportFiles ? 'At most $maxReportFiles files.' : null);
      if (bad != null) return setState(() => _error = bad);
      final bytes = await f.readAsBytes();
      if (mounted) setState(() { _files.add(_Picked(f.name, bytes)); _error = null; });
    } catch (e) {
      if (mounted) setState(() => _error = 'That file could not be read.');
    }
  }

  Future<void> _captchaStep() async {
    final token = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const CaptchaScreen()));
    if (token != null && mounted) setState(() => _captcha = token);
  }

  Future<List<_Picked>> _upload(String ref, List<_Picked> files) async {
    final failed = <_Picked>[];
    for (final f in files) {
      try {
        await ApiService().customerUploadEvidence(ref, f.bytes, f.name, _mimeOf(f.name));
      } catch (_) {
        failed.add(f);
      }
    }
    return failed;
  }

  Future<void> _submit() async {
    setState(() { _busy = true; _error = null; });
    try {
      final res = await ApiService().customerFileReport({
        'bank_org_id': _bank,
        'utr': _utr.text.trim(),
        'amount': double.parse(_amount.text),
        'paid_at': _paidAt!.toUtc().toIso8601String(),
        'sender': _sender.text.trim(),
        'receiver': _receiver.text.trim(),
        'scam_type': _scam,
        if (_ncrp.text.trim().isNotEmpty) 'ncrp_ack_no': _ncrp.text.trim(),
        if (_description.text.trim().isNotEmpty) 'description': _description.text.trim(),
        'declaration': true,
        'captcha_token': _captcha,
      }, _idem);
      final dup = res['duplicate'] == true;
      final failed = await _upload(res['ref'].toString(), dup ? [] : _files);
      if (mounted) setState(() { _doneRef = res['ref'].toString(); _duplicate = dup; _failed = failed; });
      widget.onFiled?.call();
    } catch (e) {
      if (mounted) setState(() { _error = apiErrorText(e); _captcha = null; }); // a captcha token works once
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _retry() async {
    setState(() => _busy = true);
    final failed = await _upload(_doneRef!, _failed);
    if (mounted) setState(() { _failed = failed; _busy = false; });
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.phoneVerified) {
      return MgPage(
        title: 'Report a scam',
        body: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Verify your mobile number first, so your bank can reach you about your report.', style: mgBody(14)),
          const SizedBox(height: 16),
          MgButton(label: 'Verify mobile number', semanticsId: 'customer_report_verify_phone', onPressed: widget.onNeedPhone),
        ]),
      );
    }
    if (_doneRef != null) {
      return MgPage(
        title: 'Report received',
        body: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          testId('customer_report_done', Text('${_duplicate ? 'You had already reported this payment. ' : ''}Your reference is $_doneRef. Keep it. Your bank will check the report; you do not need to do anything else.', style: mgBody(15))),
          const SizedBox(height: 12),
          Text('This does not freeze any account and is not a police complaint. If money is leaving your account right now, call your bank and the 1930 cyber helpline.', style: mgBody(13, MgColors.slate)),
          if (_failed.isNotEmpty) ...[
            const SizedBox(height: 16),
            testId('customer_report_upload_failed', Text('Your report is saved, but ${_failed.length} file${_failed.length > 1 ? 's' : ''} could not be uploaded: ${_failed.map((f) => f.name).join(', ')}.', style: mgBody(14, MgColors.ink))),
            const SizedBox(height: 8),
            MgButton(label: 'Try again', secondary: true, loading: _busy, semanticsId: 'customer_report_retry_upload', onPressed: _retry),
          ],
        ]),
      );
    }
    return MgPage(
      title: 'Report a scam',
      titleId: 'customer_report_title',
      measureBody: false,
      bottomBar: SafeArea(
        top: false,
        child: Container(
          color: MgColors.paper,
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
          child: MgButton(label: 'Submit report', loading: _busy, semanticsId: 'customer_report_submit', onPressed: _ready && !_busy ? _submit : null),
        ),
      ),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        CustomerSection(step: 1, title: 'The payment', children: [
        const AuthFieldLabel('Your bank'),
        testId('customer_report_bank', DropdownButtonFormField<int>(
          initialValue: _bank,
          isExpanded: true,
          style: authFieldText,
          decoration: authFieldDecoration(hint: 'Where the money left from', icon: Icons.account_balance_outlined),
          items: [for (final b in _banks) DropdownMenuItem(value: (b as Map)['id'] as int, child: Text(b['name'].toString()))],
          onChanged: (v) => setState(() => _bank = v),
        )),
        const SizedBox(height: 20),
        const AuthFieldLabel('UTR / transaction ID'),
        testId('customer_report_utr', TextField(controller: _utr, style: authFieldText, maxLength: 30, autocorrect: false, onChanged: (_) => setState(() {}), decoration: authFieldDecoration(hint: 'From your payment app or bank SMS', icon: Icons.tag))),
        const SizedBox(height: 12),
        const AuthFieldLabel('Amount'),
        testId('customer_report_amount', TextField(controller: _amount, style: authFieldText, keyboardType: const TextInputType.numberWithOptions(decimal: true), onChanged: (_) => setState(() {}), decoration: authFieldDecoration(hint: 'e.g. 50000', icon: Icons.currency_rupee))),
        const SizedBox(height: 20),
        const AuthFieldLabel('When you paid'),
        testId('customer_report_paid_at', MgButton(label: _paidAt == null ? 'Choose date and time' : '${_paidAt!.day}/${_paidAt!.month}/${_paidAt!.year} ${_paidAt!.hour.toString().padLeft(2, '0')}:${_paidAt!.minute.toString().padLeft(2, '0')}', secondary: true, icon: Icons.event_outlined, onPressed: _pickDate)),
        ]),
        CustomerSection(step: 2, title: 'Who was paid', children: [
        const AuthFieldLabel('Your UPI ID or account you paid from'),
        testId('customer_report_sender', TextField(controller: _sender, style: authFieldText, autocorrect: false, onChanged: (_) => setState(() {}), decoration: authFieldDecoration(hint: 'e.g. name@oksbi', icon: Icons.person_outline))),
        const SizedBox(height: 20),
        const AuthFieldLabel("Scammer's UPI ID, phone or account"),
        testId('customer_report_receiver', TextField(controller: _receiver, style: authFieldText, autocorrect: false, onChanged: (_) => setState(() {}), decoration: authFieldDecoration(hint: 'Who you paid', icon: Icons.account_balance_wallet_outlined))),
        ]),
        CustomerSection(step: 3, title: 'What happened', children: [
        const AuthFieldLabel('What kind of scam'),
        MgSegmented<String>(
          options: [for (final e in _scams.entries) (e.key, e.value)],
          selected: _scam ?? '',
          onChanged: (v) => setState(() => _scam = v),
          semanticsIdOf: (v) => 'customer_report_scam_$v',
        ),
        const SizedBox(height: 20),
        const AuthFieldLabel('NCRP acknowledgement number (optional)'),
        testId('customer_report_ncrp', TextField(controller: _ncrp, style: authFieldText, decoration: authFieldDecoration(hint: 'If you have one', icon: Icons.confirmation_number_outlined))),
        const SizedBox(height: 20),
        const AuthFieldLabel('In your words'),
        testId('customer_report_description', TextField(controller: _description, style: authFieldText, maxLines: 4, maxLength: 2000, decoration: authFieldDecoration(hint: 'How the money moved and who asked for it'))),
        ]),
        CustomerSection(step: 4, title: 'Proof', children: [
        const AuthFieldLabel('Screenshots or PDFs'),
        MgButton(label: 'Add a screenshot or PDF', secondary: true, icon: Icons.attach_file, semanticsId: 'customer_report_add_file', onPressed: _files.length >= maxReportFiles ? null : _addFile),
        const SizedBox(height: 4),
        Text('Up to $maxReportFiles files, 5 MB each. PNG, JPEG or PDF.', style: mgBody(12, MgColors.slate)),
        for (final (i, f) in _files.indexed)
          Row(children: [
            Expanded(child: Text(f.name, style: mgBody(14))),
            TextButton(onPressed: () => setState(() => _files.removeAt(i)), child: const Text('Remove')),
          ]),
        ]),
        CustomerSection(title: 'Confirm and send', children: [
        Text('This does not freeze any account and is not a police complaint. If money is leaving your account right now, call your bank and the 1930 cyber helpline.', style: mgBody(12, MgColors.slate)),
        const SizedBox(height: 8),
        testId('customer_report_declaration', CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          value: _declared,
          onChanged: (v) => setState(() => _declared = v == true),
          title: Text('I confirm this report is true. I know a false report can be refused and can lead to legal action.', style: mgBody(13)),
        )),
        MgButton(label: _captcha == null ? 'I am not a robot' : 'Captcha done', secondary: true, icon: Icons.verified_user_outlined, semanticsId: 'customer_report_captcha', onPressed: _captcha == null ? _captchaStep : null),
        if (_error != null) ...[const SizedBox(height: 12), testId('customer_report_error', Text(_error!, style: mgBody(14, AppTheme.danger)))],
        ]),
      ]),
    );
  }
}

/// The captcha runs in a small web page (Cloudflare Turnstile has no native widget) and hands the token back.
class CaptchaScreen extends StatefulWidget {
  const CaptchaScreen({super.key});

  @override
  State<CaptchaScreen> createState() => _CaptchaScreenState();
}

class _CaptchaScreenState extends State<CaptchaScreen> {
  // Cloudflare's published test key always passes: development only. Set the real one with --dart-define.
  static const siteKey = String.fromEnvironment('TURNSTILE_SITE_KEY', defaultValue: '1x00000000000000000000AA');
  static const baseUrl = String.fromEnvironment('TURNSTILE_BASE_URL', defaultValue: 'https://localhost/');
  late final WebViewController _web;

  @override
  void initState() {
    super.initState();
    _web = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..addJavaScriptChannel('Captcha', onMessageReceived: (m) {
        if (mounted) Navigator.pop(context, m.message);
      })
      ..loadHtmlString(
        '<html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
        '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script></head>'
        '<body style="display:flex;justify-content:center;padding-top:40px">'
        '<div class="cf-turnstile" data-sitekey="$siteKey" data-callback="done"></div>'
        '<script>function done(t){Captcha.postMessage(t);}</script></body></html>',
        baseUrl: baseUrl,
      );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Confirm you are a person')),
        body: testId('customer_captcha_view', WebViewWidget(controller: _web)),
      );
}

/// The customer's own reports and one simple status for each.
class CustomerMyReportsView extends StatefulWidget {
  const CustomerMyReportsView({super.key});

  @override
  State<CustomerMyReportsView> createState() => CustomerMyReportsViewState();
}

class CustomerMyReportsViewState extends State<CustomerMyReportsView> {
  List<dynamic>? _reports;
  Object? _error;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() => _error = null);
    try {
      final r = await ApiService().customerReports();
      if (mounted) setState(() => _reports = r);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _withdraw(String ref) async {
    try {
      await ApiService().customerWithdrawReport(ref);
      await load();
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final reports = _reports?.cast<Map<String, dynamic>>();
    return MgPage(
        title: 'My reports',
        measureBody: false,
        header: reports == null || reports.isEmpty ? null : ReportSummary(reports),
        onRefresh: load,
        body: _error != null
            ? MgMessage.error(_error!, onRetry: load, semanticsId: 'customer_reports')
            : reports == null
                ? const Center(child: CircularProgressIndicator())
                : reports.isEmpty
                    ? const MgEmptyNote('You have not reported anything.', semanticsId: 'customer_reports_empty')
                    : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        for (final r in reports)
                          ReportCard(
                            report: r,
                            statusText: reportStatusText[r['status']] ?? '${r['status']}',
                            onMessages: () => Navigator.push(context, MaterialPageRoute(builder: (_) => CustomerMessagesScreen(reportRef: r['ref'].toString()))),
                            onWithdraw: () => _withdraw(r['ref'].toString()),
                          ),
                      ]),
      );
  }
}

/// Verifies the person's own mobile number with a simulated SMS code.
class CustomerPhoneScreen extends StatefulWidget {
  const CustomerPhoneScreen({super.key});

  @override
  State<CustomerPhoneScreen> createState() => _CustomerPhoneScreenState();
}

class _CustomerPhoneScreenState extends State<CustomerPhoneScreen> {
  final _phone = TextEditingController();
  final _code = TextEditingController();
  bool _sent = false;
  bool _busy = false;
  String? _error;

  Future<void> _run(Future<void> Function() action) async {
    setState(() { _busy = true; _error = null; });
    try {
      await action();
    } catch (e) {
      if (mounted) setState(() => _error = apiErrorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Verify your mobile number')),
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('We need a verified mobile number so your bank can reach you about your report. The code comes by SMS (simulated: in this demo it is written to the server log).', style: mgBody(14)),
            const SizedBox(height: 16),
            testId('customer_phone_input', TextField(controller: _phone, enabled: !_sent, keyboardType: TextInputType.phone, style: authFieldText, decoration: authFieldDecoration(hint: '10-digit mobile number'))),
            const SizedBox(height: 12),
            if (!_sent)
              MgButton(label: 'Send code', loading: _busy, semanticsId: 'customer_phone_send', onPressed: () => _run(() async {
                    await ApiService().customerPhoneStart(_phone.text.trim());
                    if (mounted) setState(() => _sent = true);
                  })),
            if (_sent) ...[
              testId('customer_phone_code', TextField(controller: _code, keyboardType: TextInputType.number, maxLength: 6, style: authFieldText, decoration: authFieldDecoration(hint: '6-digit code'))),
              const SizedBox(height: 12),
              MgButton(label: 'Verify', loading: _busy, semanticsId: 'customer_phone_confirm', onPressed: () => _run(() async {
                    await ApiService().customerPhoneConfirm(_code.text.trim());
                    if (context.mounted) Navigator.pop(context);
                  })),
            ],
            if (_error != null) ...[const SizedBox(height: 12), testId('customer_phone_error', Text(_error!, style: mgBody(14, AppTheme.danger)))],
          ]),
        ),
      );
}
