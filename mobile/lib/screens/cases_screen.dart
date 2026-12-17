import 'dart:async';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../services/live_updates.dart';
import '../widgets/mg_ui.dart';
import 'case_details_screen.dart';
import 'report_incident_screen.dart';
import '../widgets/test_ids.dart';

/// All cases, or only the ones the signed-in investigator opened (the same
/// "My cases" list as the web app). Updates live when any device opens a case.
class CasesScreen extends StatefulWidget {
  const CasesScreen({super.key});

  @override
  State<CasesScreen> createState() => _CasesScreenState();
}

class _CasesScreenState extends State<CasesScreen> {
  final _api = ApiService();
  List<Map<String, dynamic>>? _cases;
  int _total = 0;
  Object? _error;
  bool _mine = FirebaseAuth.instance.currentUser != null;
  String? _status; // null: all. Same filters as the web app's Cases page.
  String? _risk;
  StreamSubscription<void>? _caseSub;

  @override
  void initState() {
    super.initState();
    _load();
    // New cases from the web or another phone appear without pulling to refresh.
    _caseSub = LiveUpdates.instance.caseChanges.listen((_) => _load());
  }

  @override
  void dispose() {
    _caseSub?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    final mine = _mine;
    try {
      final status = _status, risk = _risk;
      final page = await _api.fetchIncidentsPage(mine: mine, status: status, risk: risk);
      if (!mounted || mine != _mine || status != _status || risk != _risk) return; // filters changed while loading
      setState(() {
        _cases = ((page['cases'] as List?) ?? []).cast<Map<String, dynamic>>();
        _total = (page['total'] as num?)?.toInt() ?? _cases!.length;
        _error = null;
      });
    } catch (e) {
      if (!mounted || mine != _mine) return;
      setState(() => _error = e);
    }
  }

  void _setScope(bool mine) {
    if (mine == _mine) return;
    setState(() {
      _mine = mine;
      _cases = null;
      _error = null;
    });
    _load();
  }

  void _setFilter({String? status, String? risk, bool clearStatus = false, bool clearRisk = false}) {
    setState(() {
      if (status != null || clearStatus) _status = status;
      if (risk != null || clearRisk) _risk = risk;
      _cases = null;
      _error = null;
    });
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final cases = _cases;
    return MgPage(
      title: 'Cases',
      titleId: 'cases_title',
      backId: 'cases_back',
      subtitle: cases == null
          ? null
          : '$_total ${_mine ? 'opened by you' : 'in total'}${cases.length < _total ? ', latest ${cases.length} shown' : ''}',
      onRefresh: _load,
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          MgSegmented<bool>(
            options: const [(true, 'My cases'), (false, 'All cases')],
            selected: _mine,
            onChanged: _setScope,
            semanticsIdOf: (mine) => mine ? 'cases_scope_mine' : 'cases_scope_all',
          ),
          const SizedBox(height: 12),
          MgSegmented<String?>(
            options: const [(null, 'Any status'), ('new', 'New'), ('investigating', 'Investigating'), ('closed', 'Closed')],
            selected: _status,
            onChanged: (v) => _setFilter(status: v, clearStatus: v == null),
            semanticsIdOf: (v) => 'cases_status_${(v ?? 'all').toLowerCase().replaceAll(' ', '_')}',
          ),
          const SizedBox(height: 12),
          MgSegmented<String?>(
            options: const [(null, 'Any amount'), ('Critical', 'Critical'), ('High', 'High'), ('Medium', 'Medium'), ('Low', 'Low')],
            selected: _risk,
            onChanged: (v) => _setFilter(risk: v, clearRisk: v == null),
            semanticsIdOf: (v) => 'cases_risk_${(v ?? 'all').toLowerCase()}',
          ),
          const SizedBox(height: 20),
          _buildList(cases),
        ],
      ),
    );
  }

  Widget _buildList(List<Map<String, dynamic>>? cases) {
    final error = _error;
    if (error != null && cases == null) {
      if (error is ApiException && error.statusCode == 401) {
        return const MgMessage(
          icon: Icons.lock_outline,
          title: 'Sign in to see your cases',
          body: 'My cases lists the cases you opened. Sign in, or switch to All cases.',
          semanticsId: 'cases_sign_in_needed',
        );
      }
      return MgMessage.error(error, onRetry: _load, semanticsId: 'cases_error');
    }
    if (cases == null) return const MgSkeleton(rows: 4);
    if (cases.isEmpty) {
      return MgMessage(
        icon: Icons.folder_open_outlined,
        title: _mine ? "You haven't opened any cases" : 'No cases yet',
        body: 'Open a case from an account, or record one from scratch.',
        actionLabel: 'Open a case',
        onAction: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ReportIncidentScreen())),
        semanticsId: 'cases_empty',
      );
    }
    return MgPanel(children: [
      for (final c in cases)
        testId('case_row_${c['case_id']}', _CaseRow(
          data: c,
          showOwner: !_mine,
          onTap: () => Navigator.push(
            context,
            MaterialPageRoute(builder: (_) => CaseDetailsScreen(caseId: c['case_id'].toString())),
          ),
        )),
    ]);
  }
}

class _CaseRow extends StatelessWidget {
  const _CaseRow({required this.data, required this.showOwner, required this.onTap});
  final Map<String, dynamic> data;
  final bool showOwner;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final opened = parseTime(data['created_at']);
    final owner = data['created_by_name'] as String?;
    final type = data['incident_type']?.toString() ?? 'Case';
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 10, 14),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(data['case_id'].toString(),
                            maxLines: 1, overflow: TextOverflow.ellipsis, style: mgDisplay(16)),
                      ),
                      const SizedBox(width: 8),
                      MgPill(data['status']?.toString().replaceAll('_', ' ') ?? 'new'),
                      const Spacer(),
                      if (opened != null) Text(relativeTime(opened), style: mgBody(12)),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '$type, ${formatRupees(toDouble(data['reported_amount']))}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: mgBody(14, MgColors.ink),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    [
                      'Suspect ${data['user_id'] ?? 'not recorded'}',
                      if (showOwner) owner == null ? 'unassigned' : 'opened by $owner',
                    ].join(', '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: mgBody(13),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 4),
            const Icon(Icons.chevron_right, color: MgColors.slate, size: 20),
          ],
        ),
      ),
    );
  }
}
