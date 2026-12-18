import 'package:flutter/material.dart';
import '../services/access.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';
import 'account_investigation_screen.dart';
import 'case_details_screen.dart';

/// Asks for a line of text. Returns null if cancelled.
Future<String?> askText(BuildContext context, String title, String label, {int minLength = 0, String action = 'Save'}) =>
    showDialog<String>(
      context: context,
      builder: (_) => _AskText(title: title, label: label, minLength: minLength, action: action),
    );

class _AskText extends StatefulWidget {
  const _AskText({required this.title, required this.label, required this.minLength, required this.action});
  final String title, label, action;
  final int minLength;

  @override
  State<_AskText> createState() => _AskTextState();
}

class _AskTextState extends State<_AskText> {
  final _c = TextEditingController();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(widget.title),
        content: testId('ask_text_field', TextField(
          controller: _c,
          autofocus: true,
          maxLines: 3,
          minLines: 1,
          decoration: InputDecoration(labelText: widget.label),
          onChanged: (_) => setState(() {}),
        )),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          testId('ask_text_submit', FilledButton(
            onPressed: _c.text.trim().length < widget.minLength ? null : () => Navigator.pop(context, _c.text.trim()),
            child: Text(widget.action),
          )),
        ],
      );
}

/// Picks one of [options] (value, label). Returns null if cancelled.
Future<String?> pickOne(BuildContext context, String title, List<(String, String)> options) => showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true, // long option lists (the case results) scroll instead of overflowing
      builder: (_) => SafeArea(
        child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 16, 20, 8), child: Text(title, style: mgDisplay(18))),
          for (final (v, l) in options) testId('pick_$v', ListTile(title: Text(l), onTap: () => Navigator.pop(context, v))),
        ])),
      ),
    );

void showMessage(BuildContext context, Object error) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(apiErrorText(error))));

/// "Queue": one live alert per account, highest priority first.
class QueueView extends StatefulWidget {
  const QueueView({super.key});

  @override
  State<QueueView> createState() => _QueueViewState();
}

class _QueueViewState extends State<QueueView> {
  List<Map<String, dynamic>>? _alerts;
  Object? _error;
  bool _mine = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await ApiService().fetchQueue(mine: _mine);
      if (!mounted) return;
      setState(() {
        _alerts = (r['alerts'] as List).cast<Map<String, dynamic>>();
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final alerts = _alerts;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      MgSegmented<bool>(
        options: const [(false, 'All'), (true, 'Assigned to me')],
        selected: _mine,
        onChanged: (v) {
          setState(() {
            _mine = v;
            _alerts = null;
          });
          _load();
        },
        semanticsIdOf: (v) => v ? 'queue_scope_mine' : 'queue_scope_all',
      ),
      const SizedBox(height: 20),
      if (_error != null && alerts == null)
        MgMessage.error(_error!, onRetry: _load, semanticsId: 'queue_error')
      else if (alerts == null)
        const MgSkeleton(rows: 4)
      else if (alerts.isEmpty)
        const MgMessage(icon: Icons.inbox_outlined, title: 'The queue is empty', body: 'No account has a live alert.', semanticsId: 'queue_empty')
      else
        MgPanel(children: [
          for (final a in alerts)
            testId('queue_row_${a['id']}', _QueueRow(
              alert: a,
              onTap: () async {
                await Navigator.push(context, MaterialPageRoute(builder: (_) => AlertDetailScreen(alertId: (a['id'] as num).toInt())));
                _load();
              },
            )),
        ]),
    ]);
  }
}

String _left(String? iso) {
  final t = parseTime(iso);
  if (t == null) return '';
  final m = t.difference(DateTime.now()).inMinutes;
  return m < 0 ? '${-m} min late' : m < 120 ? '$m min left' : '${(m / 60).round()} h left';
}

class _QueueRow extends StatelessWidget {
  const _QueueRow({required this.alert, required this.onTap});
  final Map<String, dynamic> alert;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final a = alert;
    final high = a['tier'] == 'High';
    final reasons = (a['reasons'] as List?)?.join(' · ') ?? '';
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 10, 14),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                MgPill(a['tier'].toString(), flagged: high),
                const SizedBox(width: 8),
                Expanded(child: Text(a['account_id'].toString(), maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(14))),
                if (a['sla_due_at'] != null) MgPill(_left(a['sla_due_at'].toString()), flagged: a['sla_breached'] == true),
              ]),
              const SizedBox(height: 6),
              Text(
                '${formatRupees(toDouble(a['amount_at_risk']))} this week · ${a['status']}'
                '${a['assignee_name'] != null ? ' · ${a['assignee_name']}' : ''}${a['case_id'] != null ? ' · ${a['case_id']}' : ''}',
                style: mgBody(13),
              ),
              if (reasons.isNotEmpty) ...[const SizedBox(height: 2), Text(reasons, style: mgBody(13, MgColors.ink), maxLines: 2, overflow: TextOverflow.ellipsis)],
            ]),
          ),
          const Padding(padding: EdgeInsets.only(top: 2), child: Icon(Icons.chevron_right, color: MgColors.slate, size: 20)),
        ]),
      ),
    );
  }
}

const _dismissReasons = [
  ('legitimate_activity', 'Legitimate activity'),
  ('merchant', 'Merchant or shop'),
  ('legit_collection', 'Group collection'),
  ('duplicate', 'Duplicate'),
  ('other', 'Other'),
];

/// One alert: why it was raised, and the triage steps (take, escalate, snooze, dismiss, open a case).
class AlertDetailScreen extends StatefulWidget {
  const AlertDetailScreen({super.key, required this.alertId});
  final int alertId;

  @override
  State<AlertDetailScreen> createState() => _AlertDetailScreenState();
}

class _AlertDetailScreenState extends State<AlertDetailScreen> {
  Map<String, dynamic>? _alert;
  Object? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final a = await ApiService().fetchAlert(widget.alertId);
      if (!mounted) return;
      setState(() {
        _alert = a;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }

  Future<void> _run(Future<void> Function() step, {bool leave = false}) async {
    setState(() => _busy = true);
    try {
      await step();
      if (!mounted) return;
      if (leave) {
        Navigator.pop(context);
        return;
      }
      await _load();
    } catch (e) {
      if (mounted) showMessage(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = _alert;
    return MgPage(
      title: a == null ? 'Alert' : a['account_id'].toString(),
      titleId: 'alert_detail_title',
      backId: 'alert_detail_back',
      subtitle: a == null ? null : '${a['tier']} alert · ${a['status']}',
      onRefresh: _load,
      body: _body(a),
    );
  }

  Widget _body(Map<String, dynamic>? a) {
    if (_error != null && a == null) {
      if (_error is ApiException && (_error as ApiException).statusCode == 404) {
        return const MgMessage(icon: Icons.notifications_off_outlined, title: 'Alert not found', body: 'It may belong to another organisation.', semanticsId: 'alert_detail_not_found');
      }
      return MgMessage.error(_error!, onRetry: _load, semanticsId: 'alert_detail_error');
    }
    if (a == null) return const MgSkeleton(rows: 3);
    final id = (a['id'] as num).toInt();
    final api = ApiService();
    final canWork = MyAccess.instance.canWorkCases;
    final reasons = (a['reasons'] as List?)?.cast<String>() ?? const [];
    final caseId = a['case_id']?.toString();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      MgPanel(children: [
        MgFactRow('Score', '${toDouble(a['score']).round()}', semanticsId: 'alert_detail_score'),
        MgFactRow('In this week', formatRupees(toDouble(a['amount_at_risk'])), semanticsId: 'alert_detail_amount'),
        MgFactRow('Hits', '${a['hit_count']}', semanticsId: 'alert_detail_hits'),
        MgFactRow('Assigned to', a['assignee_name']?.toString() ?? 'Nobody', semanticsId: 'alert_detail_assignee'),
        if (a['sla_due_at'] != null) MgFactRow('First action', _left(a['sla_due_at'].toString()), semanticsId: 'alert_detail_sla'),
      ]),
      const SizedBox(height: 24),
      const MgSectionTitle('Why it was raised'),
      for (final r in reasons) Padding(padding: const EdgeInsets.only(bottom: 6), child: Text('• $r', style: mgBody(15, MgColors.ink))),
      const SizedBox(height: 24),
      MgButton(
        label: 'Investigate the account',
        semanticsId: 'alert_detail_investigate',
        icon: Icons.manage_search,
        secondary: true,
        onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: a['account_id'].toString()))),
      ),
      if (caseId != null) ...[
        const SizedBox(height: 12),
        MgButton(
          label: 'Open $caseId',
          semanticsId: 'alert_detail_open_existing_case',
          icon: Icons.folder_open,
          onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => CaseDetailsScreen(caseId: caseId))),
        ),
      ],
      if (canWork && ['open', 'assigned', 'snoozed', 'escalated'].contains(a['status'])) ...[
        if (caseId == null) ...[
          const SizedBox(height: 12),
          MgButton(
            label: 'Open a case',
            semanticsId: 'alert_detail_open_case',
            icon: Icons.add,
            loading: _busy,
            onPressed: () => _run(() async {
              final c = await api.openCaseFromAlert(id);
              if (!mounted) return;
              await Navigator.push(context, MaterialPageRoute(builder: (_) => CaseDetailsScreen(caseId: c['case_id'].toString())));
            }),
          ),
        ],
        const SizedBox(height: 12),
        MgButton(label: 'Take it', semanticsId: 'alert_detail_assign', secondary: true, onPressed: _busy ? null : () => _run(() => api.triageAlert(id, 'assign'))),
        const SizedBox(height: 12),
        MgButton(
          label: 'Escalate',
          semanticsId: 'alert_detail_escalate',
          secondary: true,
          onPressed: _busy || a['status'] == 'escalated' ? null : () => _run(() => api.triageAlert(id, 'escalate')),
        ),
        const SizedBox(height: 12),
        MgButton(
          label: 'Snooze for 4 hours',
          semanticsId: 'alert_detail_snooze',
          secondary: true,
          onPressed: _busy ? null : () async {
            final why = await askText(context, 'Snooze', 'Why (at least 3 characters)', minLength: 3, action: 'Snooze');
            if (why != null) await _run(() => api.triageAlert(id, 'snooze', {'hours': 4, 'reason': why}), leave: true);
          },
        ),
        const SizedBox(height: 12),
        MgButton(
          label: 'Dismiss',
          semanticsId: 'alert_detail_dismiss',
          secondary: true,
          onPressed: _busy ? null : () async {
            final code = await pickOne(context, 'Why dismiss it?', _dismissReasons);
            if (code == null || !mounted) return;
            final note = await askText(context, 'Dismiss', 'Note (optional)', action: 'Dismiss');
            if (note != null) await _run(() => api.triageAlert(id, 'dismiss', {'reason_code': code, if (note.isNotEmpty) 'note': note}), leave: true);
          },
        ),
      ],
    ]);
  }
}
