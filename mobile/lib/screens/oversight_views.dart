import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';

import '../services/access.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';
import 'queue_view.dart';

const _tagNames = {'merchant': 'Merchant', 'legit_collection': 'Legitimate collection', 'whitelisted': 'Whitelisted'};

/// Objections to a hold or freeze. The bank desk records one; an investigator of the case decides it.
class AppealsSection extends StatefulWidget {
  const AppealsSection({super.key});

  @override
  State<AppealsSection> createState() => _AppealsSectionState();
}

class _AppealsSectionState extends State<AppealsSection> {
  List<Map<String, dynamic>>? _rows;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final rows = await ApiService().fetchAppeals();
      if (mounted) setState(() => _rows = rows);
    } catch (e) {
      if (mounted) showMessage(context, e);
    }
  }

  Future<void> _run(Future<void> Function() step) async {
    try {
      await step();
      await _load();
    } catch (e) {
      if (mounted) showMessage(context, e);
    }
  }

  Future<void> _file() async {
    final number = await askText(context, 'Record an appeal', 'Hold request number', minLength: 1, action: 'Next');
    final action = int.tryParse(number ?? '');
    if (action == null || !mounted) return;
    final reason = await askText(context, 'Record an appeal', 'Why the holder says it is wrong', minLength: 10, action: 'Record');
    if (reason != null) await _run(() => ApiService().fileAppeal(action, reason));
  }

  Future<void> _decide(int id, String decision) async {
    final note = await askText(context, decision == 'upheld' ? 'Uphold the hold' : 'Ask for release', 'Reason (required)', minLength: 5);
    if (note != null) await _run(() => ApiService().decideAppeal(id, decision, note));
  }

  Future<void> _attach(int id) async {
    final f = await FilePicker.pickFile();
    if (f == null) return;
    await _run(() async => ApiService().uploadAppealFile(id, await f.readAsBytes(), f.name));
  }

  Future<void> _open(int id, Map<String, dynamic> file) => _run(() async {
        final bytes = await ApiService().appealFile(id, (file['id'] as num).toInt());
        await SharePlus.instance.share(ShareParams(
          files: [XFile.fromData(Uint8List.fromList(bytes), mimeType: file['mime'].toString())],
          fileNameOverrides: [file['name'].toString()],
        ));
      });

  @override
  Widget build(BuildContext context) {
    final rows = _rows ?? const <Map<String, dynamic>>[];
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SizedBox(height: 28),
      const MgSectionTitle('Appeals', 'Objections to a hold, recorded by the bank'),
      if (MyAccess.instance.isBankDesk) ...[
        MgButton(label: 'Record an appeal', semanticsId: 'appeal_file', secondary: true, onPressed: _file),
        const SizedBox(height: 12),
      ],
      if (_rows != null && rows.isEmpty) const MgEmptyNote('No appeals.', semanticsId: 'appeals_empty'),
      if (rows.isNotEmpty)
        MgPanel(children: [
          for (final a in rows)
            testId('appeal_row_${a['id']}', Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${a['ref']} · ${a['account_id']}', style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600)),
                const SizedBox(height: 4),
                Text(a['reason'].toString(), style: mgBody(14, MgColors.ink)),
                Text('${a['status']}${a['overdue'] == true ? ', past deadline' : ''} · ${a['case_id']} · request #${a['action_id']}', style: mgBody(13)),
                for (final f in (a['files'] as List? ?? const []).cast<Map<String, dynamic>>())
                  TextButton.icon(onPressed: () => _open((a['id'] as num).toInt(), f), icon: const Icon(Icons.attach_file), label: Text(f['name'].toString())),
                if (MyAccess.instance.isBankDesk && a['status'] == 'open' && (a['files'] as List? ?? const []).length < 3)
                  TextButton.icon(onPressed: () => _attach((a['id'] as num).toInt()), icon: const Icon(Icons.upload_file), label: const Text('Attach file')),
                if (MyAccess.instance.canWorkCases && a['status'] == 'open') ...[
                  const SizedBox(height: 10),
                  Row(children: [
                    Expanded(child: MgButton(label: 'Uphold', semanticsId: 'appeal_uphold_${a['id']}', onPressed: () => _decide((a['id'] as num).toInt(), 'upheld'))),
                    const SizedBox(width: 10),
                    Expanded(child: MgButton(label: 'Release', secondary: true, semanticsId: 'appeal_release_${a['id']}', onPressed: () => _decide((a['id'] as num).toInt(), 'released'))),
                  ]),
                ],
              ]),
            )),
        ]),
    ]);
  }
}

/// Tags that explain why many people pay an account, and the shared mule list's warning.
class AccountTagsSection extends StatefulWidget {
  const AccountTagsSection({super.key, required this.accountId});
  final String accountId;

  @override
  State<AccountTagsSection> createState() => _AccountTagsSectionState();
}

class _AccountTagsSectionState extends State<AccountTagsSection> {
  List<Map<String, dynamic>> _tags = const [];
  bool _listed = false;

  bool get _canTag => MyAccess.instance.canWorkCases || MyAccess.instance.isBankDesk;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await ApiService().fetchAccountTags(widget.accountId);
      if (!mounted) return;
      setState(() {
        _tags = (r['tags'] as List? ?? const []).cast<Map<String, dynamic>>();
        _listed = r['listed_by_other_organisation'] == true;
      });
    } catch (_) {
      // Tags are extra information: the account screen works without them.
    }
  }

  Future<void> _run(Future<void> Function() step) async {
    try {
      await step();
      await _load();
    } catch (e) {
      if (mounted) showMessage(context, e);
    }
  }

  Future<void> _add() async {
    final tag = await pickOne(context, 'Tag this account', [for (final e in _tagNames.entries) (e.key, e.value)]);
    if (tag == null || !mounted) return;
    final reason = await askText(context, 'Why?', 'At least 5 characters. Lasts 30 days.', minLength: 5, action: 'Add');
    if (reason != null) await _run(() => ApiService().addAccountTag(widget.accountId, tag, reason));
  }

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (_listed) ...[
          const SizedBox(height: 16),
          testId('shared_indicator', Text("Another organisation has confirmed this UPI ID as a mule's.", style: mgBody(14, MgColors.ink).copyWith(fontWeight: FontWeight.w700))),
        ],
        if (_tags.isNotEmpty) ...[
          const SizedBox(height: 16),
          MgPanel(children: [
            for (final t in _tags)
              testId('tag_${t['tag']}', ListTile(
                title: Text(_tagNames[t['tag']] ?? t['tag'].toString()),
                subtitle: Text('${t['reason']} · ${t['set_by_name']}'),
                trailing: _canTag
                    ? IconButton(
                        tooltip: 'Remove tag',
                        icon: const Icon(Icons.close),
                        onPressed: () => _run(() => ApiService().removeAccountTag(widget.accountId, t['tag'].toString())),
                      )
                    : null,
              )),
          ]),
        ],
        if (_canTag) ...[
          const SizedBox(height: 12),
          MgButton(label: 'Add a tag', semanticsId: 'tag_add', secondary: true, onPressed: _add),
        ],
      ]);
}

/// For supervisors: accounts opened in the last 7 days that no alert, case or complaint is about.
class AccessReportSection extends StatefulWidget {
  const AccessReportSection({super.key});

  @override
  State<AccessReportSection> createState() => _AccessReportSectionState();
}

class _AccessReportSectionState extends State<AccessReportSection> {
  List<Map<String, dynamic>>? _views;

  @override
  void initState() {
    super.initState();
    ApiService().fetchAccessReport().then((v) {
      if (mounted) setState(() => _views = v);
    }).catchError((_) {});
  }

  @override
  Widget build(BuildContext context) {
    final views = _views;
    if (views == null) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const MgSectionTitle('Unusual access', 'Last 7 days: no alert, case or complaint'),
      if (views.isEmpty)
        const MgEmptyNote('None.', semanticsId: 'access_report_empty')
      else
        MgPanel(children: [for (final v in views) MgFactRow('${v['name']}', '${v['account_id']} · ${v['views']}×', mono: true)]),
      const SizedBox(height: 24),
    ]);
  }
}
