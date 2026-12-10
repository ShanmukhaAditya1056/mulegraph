import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';

/// One case as stored by the API, with a way into the suspect's account.
class CaseDetailsScreen extends StatefulWidget {
  const CaseDetailsScreen({super.key, required this.caseId});
  final String caseId;

  @override
  State<CaseDetailsScreen> createState() => _CaseDetailsScreenState();
}

class _CaseDetailsScreenState extends State<CaseDetailsScreen> {
  Map<String, dynamic>? _case;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final c = await ApiService().fetchCase(widget.caseId);
      if (!mounted) return;
      setState(() => _case = c);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = _case;
    final opened = parseTime(c?['created_at']);
    return MgPage(
      title: widget.caseId,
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
        );
      }
      return MgMessage.error(_error!, onRetry: _load);
    }
    if (c == null) return const MgSkeleton(rows: 3);

    final suspect = c['user_id']?.toString() ?? '';
    final details = (c['description'] as String?)?.trim() ?? '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        MgPanel(children: [
          MgFactRow('Status', c['status']?.toString() ?? 'Open'),
          MgFactRow('Suspect', suspect.isEmpty ? 'Not recorded' : suspect, mono: suspect.isNotEmpty),
          MgFactRow('What happened', c['incident_type']?.toString() ?? 'Not recorded'),
          MgFactRow('Amount', formatRupees(toDouble(c['reported_amount']))),
          MgFactRow('Opened by', (c['created_by_name'] as String?) ?? 'Unassigned'),
        ]),
        const SizedBox(height: 28),
        const MgSectionTitle('Details'),
        Text(details.isEmpty ? 'No details were added.' : details, style: mgBody(15, details.isEmpty ? MgColors.slate : MgColors.ink)),
        if (suspect.isNotEmpty) ...[
          const SizedBox(height: 28),
          MgButton(
            label: 'Investigate the suspect account',
            icon: Icons.manage_search,
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: suspect)),
            ),
          ),
        ],
      ],
    );
  }
}
