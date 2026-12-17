import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';
import 'evidence_check_screen.dart';
import '../widgets/test_ids.dart';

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
          MgFactRow('Status', c['status']?.toString() ?? 'Open', semanticsId: 'case_details_status'),
          MgFactRow('Suspect', suspect.isEmpty ? 'Not recorded' : suspect,
              mono: suspect.isNotEmpty, semanticsId: 'case_details_suspect'),
          MgFactRow('What happened', c['incident_type']?.toString() ?? 'Not recorded',
              semanticsId: 'case_details_type'),
          MgFactRow('Amount', formatRupees(toDouble(c['reported_amount'])), semanticsId: 'case_details_amount'),
          MgFactRow('Opened by', (c['created_by_name'] as String?) ?? 'Unassigned',
              semanticsId: 'case_details_opened_by'),
        ]),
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
      ],
    );
  }
}
