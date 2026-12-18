import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';
import 'evidence_check_screen.dart';
import '../widgets/test_ids.dart';
import '../services/access.dart';
import 'queue_view.dart';

// Mirrors api/src/lib/cases.ts. The API decides; the app only offers the next steps.
const _next = {
  'new': ['triage'],
  'triage': ['investigating', 'closed'],
  'investigating': ['escalated', 'closed'],
  'escalated': ['investigating', 'closed'],
  'action_pending': ['investigating'],
  'action_taken': ['closed'],
  'closed': ['investigating'],
};
const _dispositions = [
  ('confirmed_mule', 'Confirmed mule\nKnowingly moved fraud money for others.'),
  ('unwitting_mule', 'Unwitting mule\nMoved fraud money after being tricked or lending the account.'),
  ('victim_account', 'Victim account\nLost money, or forwarded it on a fraudster’s instructions.'),
  ('false_positive', 'False positive\nA legitimate explanation was checked.'),
  ('insufficient_evidence', 'Insufficient evidence\nNeither could be shown.'),
  ('commercial_dispute', 'Commercial dispute\nA purchase or service went wrong; not mule activity.'),
];
const _bases = [
  ('ncrp_ack', 'NCRP acknowledgement'),
  ('police_notice', 'Police notice'),
  ('court_order', 'Court order'),
  ('complaint', 'Corroborated (L2) complaint'),
];

/// One case as stored by the API, with a way into the suspect's account.
class CaseDetailsScreen extends StatefulWidget {
  const CaseDetailsScreen({super.key, required this.caseId});
  final String caseId;

  @override
  State<CaseDetailsScreen> createState() => _CaseDetailsScreenState();
}

class _CaseDetailsScreenState extends State<CaseDetailsScreen> {
  Map<String, dynamic>? _case;
  List<Map<String, dynamic>> _events = const [];
  Object? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final api = ApiService();
      final c = await api.fetchCase(widget.caseId);
      final events = await api.fetchCaseEvents(widget.caseId).catchError((_) => <Map<String, dynamic>>[]);
      if (!mounted) return;
      setState(() {
        _case = c;
        _events = events;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }

  Future<void> _run(Future<void> Function() step) async {
    setState(() => _busy = true);
    try {
      await step();
      await _load();
    } catch (e) {
      if (mounted) showMessage(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _move(String to) async {
    if (to == 'closed') {
      final d = await pickOne(context, 'Close the case as', _dispositions);
      if (d == null) return;
      await _run(() => ApiService().changeCase(widget.caseId, {'status': 'closed', 'disposition': d}));
    } else {
      await _run(() => ApiService().changeCase(widget.caseId, {'status': to}));
    }
  }

  Future<void> _askAction(Map<String, dynamic> c) async {
    final type = await pickOne(context, 'Ask the bank to', [('hold', 'Hold an amount'), ('debit_freeze', 'Freeze debits'), ('monitor', 'Monitor the account')]);
    if (type == null || !mounted) return;
    final account = await askText(context, 'Account', 'Account ID', minLength: 1, action: 'Next');
    if (account == null || !mounted) return;
    double? amount;
    if (type == 'hold') {
      final a = await askText(context, 'Amount to hold', 'Amount in rupees', minLength: 1, action: 'Next');
      amount = a == null ? null : double.tryParse(a);
      if (amount == null || !mounted) return;
    }
    String? kind, ref;
    if (type != 'monitor') {
      kind = await pickOne(context, 'Legal basis', _bases);
      if (kind == null || !mounted) return;
      ref = await askText(context, 'Reference', kind == 'complaint' ? 'Complaint reference' : 'Notice or acknowledgement number', minLength: 1, action: 'Send request');
      if (ref == null) return;
    }
    await _run(() => ApiService().requestAction({
          'case_id': widget.caseId, 'account_id': account, 'type': type, 'amount': ?amount,
          if (kind != null) ...{'legal_basis_kind': kind, 'legal_basis_ref': ref},
        }));
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Request sent. A different supervisor has to approve it.')));
  }

  Future<void> _sharePdf() => _run(() async {
        final bytes = await ApiService().casePdf(widget.caseId);
        final name = '${widget.caseId}-report.pdf';
        await SharePlus.instance.share(ShareParams(
          files: [XFile.fromData(Uint8List.fromList(bytes), mimeType: 'application/pdf')],
          fileNameOverrides: [name],
        ));
      });

  String _event(Map<String, dynamic> e) {
    final p = (e['payload'] as Map?) ?? const {};
    return switch (e['type']) {
      'created' => 'Case opened',
      'status' => 'Status ${p['from']} to ${p['to']}${p['disposition'] != null ? ' (${p['disposition'].toString().replaceAll('_', ' ')})' : ''}',
      'comment' => p['comment'].toString(),
      'assign' => 'Assigned to ${p['name']}',
      'priority' => 'Priority ${p['from']} to ${p['to']}',
      'link' => 'Linked ${p['kind']} ${p['ref_id']}',
      'action' => 'Bank action #${p['id']}: ${p['step'].toString().replaceAll('_', ' ')}',
      'evidence' => 'Evidence #${p['id']}: ${p['step']}',
      _ => e['type'].toString(),
    };
  }

  @override
  Widget build(BuildContext context) {
    final c = _case;
    final opened = parseTime(c?['created_at']);
    return MgPage(
      title: widget.caseId,
      titleId: 'case_details_title',
      backId: 'case_details_back',
      subtitle: opened == null ? null : 'Opened ${dateTimeLabel(opened)}',
      onRefresh: _load,
      body: _buildBody(c),
    );
  }

  Widget _buildBody(Map<String, dynamic>? c) {
    if (_error != null && c == null) {
      if (_error is ApiException && (_error as ApiException).statusCode == 404) {
        return const MgMessage(
          icon: Icons.folder_off_outlined,
          title: 'Case not found',
          body: 'It may have been removed. Go back to the case list and refresh it.',
          semanticsId: 'case_details_not_found',
        );
      }
      return MgMessage.error(_error!, onRetry: _load, semanticsId: 'case_details_error');
    }
    if (c == null) return const MgSkeleton(rows: 3);

    final suspect = c['user_id']?.toString() ?? '';
    final details = (c['description'] as String?)?.trim() ?? '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        MgPanel(children: [
          MgFactRow('Status', c['status']?.toString().replaceAll('_', ' ') ?? 'new', semanticsId: 'case_details_status'),
          MgFactRow('Suspect', suspect.isEmpty ? 'Not recorded' : suspect,
              mono: suspect.isNotEmpty, semanticsId: 'case_details_suspect'),
          MgFactRow('What happened', c['incident_type']?.toString() ?? 'Not recorded',
              semanticsId: 'case_details_type'),
          MgFactRow('Amount', formatRupees(toDouble(c['reported_amount'])), semanticsId: 'case_details_amount'),
          MgFactRow('Opened by', (c['created_by_name'] as String?) ?? 'Unassigned',
              semanticsId: 'case_details_opened_by'),
          MgFactRow('Owner', (c['owner_name'] as String?) ?? 'Nobody', semanticsId: 'case_details_owner'),
          MgFactRow('Priority', c['priority']?.toString() ?? 'Medium', semanticsId: 'case_details_priority'),
          if (c['disposition'] != null)
            MgFactRow('Closed as', c['disposition'].toString().replaceAll('_', ' '), semanticsId: 'case_details_disposition'),
        ]),
        if (MyAccess.instance.canWorkCases) ...[
          const SizedBox(height: 24),
          const MgSectionTitle('Next steps'),
          for (final to in _next[c['status']] ?? const <String>[]) ...[
            MgButton(
              label: to == 'closed' ? 'Close the case' : c['status'] == 'closed' ? 'Reopen' : 'Move to ${to.replaceAll('_', ' ')}',
              semanticsId: 'case_move_$to',
              secondary: to == 'closed',
              loading: _busy,
              onPressed: () => _move(to),
            ),
            const SizedBox(height: 10),
          ],
          MgButton(label: 'PDF report', semanticsId: 'case_pdf', icon: Icons.picture_as_pdf_outlined, secondary: true, onPressed: _busy ? null : _sharePdf),
          const SizedBox(height: 10),
          if (['investigating', 'escalated', 'action_pending', 'action_taken'].contains(c['status']))
            MgButton(label: 'Ask a bank to act', semanticsId: 'case_ask_action', icon: Icons.account_balance_outlined, secondary: true, onPressed: _busy ? null : () => _askAction(c)),
        ],
        const SizedBox(height: 28),
        const MgSectionTitle('Details'),
        testId('case_details_details', Text(details.isEmpty ? 'No details were added.' : details, style: mgBody(15, details.isEmpty ? MgColors.slate : MgColors.ink))),
        if (suspect.isNotEmpty) ...[
          const SizedBox(height: 28),
          MgButton(
            label: 'Investigate the suspect account',
            semanticsId: 'case_details_investigate',
            icon: Icons.manage_search,
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: suspect)),
            ),
          ),
        ],
        const SizedBox(height: 12),
        MgButton(
          label: 'Check a file against evidence',
          semanticsId: 'case_details_check_evidence',
          icon: Icons.fingerprint,
          secondary: true,
          onPressed: () => Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => EvidenceCheckScreen(caseId: widget.caseId, incidentId: (c['id'] as num?)?.toInt()),
            ),
          ),
        ),
        const SizedBox(height: 28),
        const MgSectionTitle('Timeline'),
        if (MyAccess.instance.canWorkCases) ...[
          MgButton(
            label: 'Add a comment',
            semanticsId: 'case_comment',
            icon: Icons.chat_bubble_outline,
            secondary: true,
            onPressed: _busy ? null : () async {
              final t = await askText(context, 'Comment', 'What should the case record?', minLength: 1, action: 'Add');
              if (t != null) await _run(() => ApiService().commentOnCase(widget.caseId, t));
            },
          ),
          const SizedBox(height: 12),
        ],
        for (final e in _events.reversed)
          testId('case_event_${e['id']}', Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(_event(e), style: mgBody(14, MgColors.ink)),
              Text('${parseTime(e['at']) == null ? '' : dateTimeLabel(parseTime(e['at'])!)} · ${e['actor_name'] ?? 'system'}', style: mgBody(12)),
            ]),
          )),
      ],
    );
  }
}
