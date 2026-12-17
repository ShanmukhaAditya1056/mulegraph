import 'package:crypto/crypto.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';

/// SHA-256 of everything [bytes] yields, as 64 lowercase hex characters. Reads the
/// stream chunk by chunk, so a large file is never held in memory at once.
Future<String> sha256Hex(Stream<List<int>> bytes) async => (await sha256.bind(bytes).first).toString();

enum _Stage { idle, hashing, checking, done, failed }

/// Checks a file on the phone against the evidence registered with MuleGraph.
/// Only the file's SHA-256 fingerprint is sent; the file itself never leaves the phone.
class EvidenceCheckScreen extends StatefulWidget {
  const EvidenceCheckScreen({super.key, required this.caseId, this.incidentId});
  final String caseId;

  /// The case's row id, which is how evidence records refer to their case.
  final int? incidentId;

  @override
  State<EvidenceCheckScreen> createState() => _EvidenceCheckScreenState();
}

class _EvidenceCheckScreenState extends State<EvidenceCheckScreen> {
  _Stage _stage = _Stage.idle;
  String? _fileName;
  String? _sha;
  Map<String, dynamic>? _result;
  Object? _error;

  bool get _busy => _stage == _Stage.hashing || _stage == _Stage.checking;

  Future<void> _pick() async {
    final PlatformFile? file;
    try {
      file = await FilePicker.pickFile();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _stage = _Stage.failed;
        _fileName = null;
        _sha = null;
        _error = e;
      });
      return;
    }
    if (file == null || !mounted) return; // cancelled
    final name = file.name;
    setState(() {
      _stage = _Stage.hashing;
      _fileName = name;
      _sha = null;
      _result = null;
      _error = null;
    });
    try {
      final hex = await sha256Hex(file.readAsByteStream());
      if (!mounted) return;
      setState(() => _sha = hex);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _stage = _Stage.failed;
        _error = e;
      });
      return;
    }
    await _verify();
  }

  Future<void> _verify() async {
    setState(() {
      _stage = _Stage.checking;
      _error = null;
    });
    try {
      final r = await ApiService().verifyEvidence(_sha!);
      if (!mounted) return;
      setState(() {
        _stage = _Stage.done;
        _result = r;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _stage = _Stage.failed;
        _error = e;
      });
    }
  }

  @override
  Widget build(BuildContext context) => MgPage(
        title: 'Check a file',
        titleId: 'evidence_check_title',
        backId: 'evidence_check_back',
        subtitle: 'Against the evidence registered for ${widget.caseId} and other cases',
        bottomBar: SafeArea(
          top: false,
          child: Container(
            color: MgColors.paper,
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
            child: MgButton(
              label: _fileName == null ? 'Choose a file' : 'Choose another file',
              icon: Icons.upload_file,
              loading: _busy,
              semanticsId: 'evidence_check_pick',
              onPressed: _pick,
            ),
          ),
        ),
        body: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_fileName != null) ...[
              MgPanel(children: [
                MgFactRow('File', _fileName!, semanticsId: 'evidence_check_file_name'),
                if (_sha != null) MgFactRow('SHA-256', _sha!, mono: true, semanticsId: 'evidence_check_sha256'),
              ]),
              const SizedBox(height: 24),
            ],
            _buildStatus(),
          ],
        ),
      );

  Widget _buildStatus() {
    switch (_stage) {
      case _Stage.idle:
        return const _Status(
          icon: Icons.fingerprint,
          title: 'No file chosen',
          detail: 'Choose a photo, PDF or any other file. The phone works out its SHA-256 fingerprint and '
              'only the fingerprint is sent, never the file.',
        );
      case _Stage.hashing:
        return const _Status(icon: Icons.hourglass_top, title: 'Computing fingerprint…', detail: 'Reading the file on this phone.');
      case _Stage.checking:
        return const _Status(icon: Icons.hourglass_top, title: 'Checking…', detail: 'Looking up the fingerprint.');
      case _Stage.failed:
        // A failure to read or to check is not a verdict about the file.
        if (_sha == null) {
          return MgMessage(
            icon: Icons.error_outline,
            title: "Couldn't read this file",
            body: 'Choose it again, or pick a copy saved on the phone.',
            semanticsId: 'evidence_check_error',
          );
        }
        return MgMessage.error(_error!, onRetry: _verify, semanticsId: 'evidence_check_error');
      case _Stage.done:
        return EvidenceVerdict(result: _result!, incidentId: widget.incidentId);
    }
  }
}

/// The answer for one fingerprint. "No match" only means this exact file isn't
/// registered; it says nothing about whether the file was changed.
class EvidenceVerdict extends StatelessWidget {
  const EvidenceVerdict({super.key, required this.result, this.incidentId});
  final Map<String, dynamic> result;
  final int? incidentId;

  @override
  Widget build(BuildContext context) {
    final evidence = result['evidence'] as Map<String, dynamic>?;
    if (result['match'] != true || evidence == null) {
      return const _Status(
        icon: Icons.help_outline,
        title: 'No match',
        detail: 'No registered evidence has this fingerprint. Any change to a file, even re-saving or '
            'compressing it, gives a different fingerprint, so compare with the original if you have it.',
      );
    }
    final caseRow = (evidence['incident_id'] as num?)?.toInt();
    final sameCase = caseRow != null && caseRow == incidentId;
    final registered = parseTime(evidence['uploaded_at']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const _Status(
          icon: Icons.verified_outlined,
          title: 'Matches registered evidence',
          detail: 'This file is byte for byte the same as a file registered as evidence.',
        ),
        const SizedBox(height: 20),
        MgPanel(children: [
          MgFactRow('Evidence ID', '${evidence['id']}', semanticsId: 'evidence_check_fact_evidence_id'),
          MgFactRow(
            'Case',
            caseRow == null ? 'Not linked to a case' : (sameCase ? 'This case' : 'Another case (#$caseRow)'),
            semanticsId: 'evidence_check_fact_case',
          ),
          MgFactRow('File type', evidence['file_type']?.toString() ?? 'Not recorded',
              semanticsId: 'evidence_check_fact_file_type'),
          if (registered != null)
            MgFactRow('Registered', dateTimeLabel(registered), semanticsId: 'evidence_check_fact_registered'),
        ]),
        if (caseRow != null && !sameCase) ...[
          const SizedBox(height: 12),
          MgEmptyNote('This file was registered for a different case.', semanticsId: 'evidence_check_other_case'),
        ],
      ],
    );
  }
}

class _Status extends StatelessWidget {
  const _Status({required this.icon, required this.title, required this.detail});
  final IconData icon;
  final String title;
  final String detail;

  @override
  Widget build(BuildContext context) => Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 28, color: MgColors.ink),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                testId('evidence_check_status', Text(title, style: mgDisplay(19))),
                const SizedBox(height: 4),
                testId('evidence_check_detail', Text(detail, style: mgBody(14))),
              ],
            ),
          ),
        ],
      );
}
