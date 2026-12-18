import 'package:flutter/material.dart';
import '../services/access.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';
import 'oversight_views.dart';
import 'queue_view.dart';

const _types = {'hold': 'Hold', 'debit_freeze': 'Debit freeze', 'monitor': 'Monitor', 'release': 'Release'};
const _basis = {
  'ncrp_ack': 'NCRP acknowledgement',
  'police_notice': 'Police notice',
  'court_order': 'Court order',
  'complaint': 'Corroborated complaint',
  'none': '',
};

/// Bank action requests: a supervisor other than the maker approves; then the bank's own desk records what it did.
/// A simulation: nothing here moves money.
class ActionsView extends StatefulWidget {
  const ActionsView({super.key});

  @override
  State<ActionsView> createState() => _ActionsViewState();
}

class _ActionsViewState extends State<ActionsView> {
  List<Map<String, dynamic>>? _rows;
  Object? _error;
  bool _busy = false;

  String get _status => MyAccess.instance.isBankDesk ? 'approved' : 'requested';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final rows = await ApiService().fetchActions(status: _status);
      if (!mounted) return;
      setState(() {
        _rows = rows;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }

  Future<void> _step(int id, String step, [Map<String, dynamic> body = const {}]) async {
    setState(() => _busy = true);
    try {
      await ApiService().actionStep(id, step, body);
      await _load();
    } catch (e) {
      if (mounted) showMessage(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final rows = _rows;
    final desk = MyAccess.instance.isBankDesk;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text(desk ? 'Approved requests waiting for your bank.' : 'Requests waiting for a supervisor other than the person who asked.', style: mgBody(14)),
      const SizedBox(height: 16),
      if (_error != null && rows == null)
        MgMessage.error(_error!, onRetry: _load, semanticsId: 'actions_error')
      else if (rows == null)
        const MgSkeleton(rows: 3)
      else if (rows.isEmpty)
        const MgMessage(icon: Icons.account_balance_outlined, title: 'Nothing waiting', body: 'No request needs you right now.', semanticsId: 'actions_empty')
      else
        MgPanel(children: [
          for (final a in rows)
            testId('action_row_${a['id']}', Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  MgPill(a['status'].toString()),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      '${_types[a['type']]}${a['amount'] != null ? ' ${formatRupees(toDouble(a['amount']))}' : ''} · ${a['account_id']}',
                      style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600),
                    ),
                  ),
                ]),
                const SizedBox(height: 4),
                Text(
                  '${a['case_id']} · asked by ${a['maker_name']} · basis: ${_basis[a['legal_basis_kind']]} ${a['legal_basis_ref'] ?? ''}'.trim(),
                  style: mgBody(13),
                ),
                if (a['unrelated_view'] == true)
                  Text('Unconnected staff viewed this account beforehand: review.', style: mgBody(13, MgColors.ink).copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 10),
                if (!desk && a['status'] == 'requested')
                  Row(children: [
                    Expanded(child: MgButton(label: 'Approve', semanticsId: 'action_approve_${a['id']}', loading: _busy, onPressed: () => _step((a['id'] as num).toInt(), 'approve'))),
                    const SizedBox(width: 10),
                    Expanded(
                      child: MgButton(
                        label: 'Reject',
                        secondary: true,
                        semanticsId: 'action_reject_${a['id']}',
                        onPressed: _busy ? null : () async {
                          final note = await askText(context, 'Reject this request', 'Why (required)', minLength: 3, action: 'Reject');
                          if (note != null) await _step((a['id'] as num).toInt(), 'reject', {'note': note});
                        },
                      ),
                    ),
                  ]),
                if (desk && a['status'] == 'approved')
                  Row(children: [
                    Expanded(
                      child: MgButton(
                        label: 'Record action',
                        semanticsId: 'action_accept_${a['id']}',
                        onPressed: _busy ? null : () async {
                          final note = await askText(context, 'What the bank did', 'For example the amount held');
                          if (note != null) await _step((a['id'] as num).toInt(), 'bank-decision', {'decision': 'accepted', if (note.isNotEmpty) 'note': note});
                        },
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: MgButton(
                        label: 'Decline',
                        secondary: true,
                        semanticsId: 'action_decline_${a['id']}',
                        onPressed: _busy ? null : () => _step((a['id'] as num).toInt(), 'bank-decision', {'decision': 'rejected', 'note': 'Declined by the bank'}),
                      ),
                    ),
                  ]),
              ]),
            )),
        ]),
      const AppealsSection(),
    ]);
  }
}
