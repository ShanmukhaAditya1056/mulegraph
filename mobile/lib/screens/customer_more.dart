import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:share_plus/share_plus.dart';

import '../services/api_service.dart';
import '../widgets/auth_ui.dart' show authFieldDecoration, authFieldText;
import '../widgets/customer_ui.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';

String _when(Object? iso) {
  final d = DateTime.tryParse('$iso')?.toLocal();
  return d == null ? '' : '${d.day}/${d.month}/${d.year} ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}

/// What happened to the customer's reports. Opening the screen marks everything read.
class CustomerNotificationsScreen extends StatefulWidget {
  const CustomerNotificationsScreen({super.key});

  @override
  State<CustomerNotificationsScreen> createState() => _CustomerNotificationsScreenState();
}

class _CustomerNotificationsScreenState extends State<CustomerNotificationsScreen> {
  List<Map<String, dynamic>>? _rows;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final rows = await ApiService().customerNotifications();
      if (mounted) setState(() => _rows = rows);
      if (rows.any((n) => n['read'] != true)) await ApiService().customerReadNotifications();
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) => MgPage(
        title: 'Notifications',
        onRefresh: _load,
        body: _error != null
            ? MgMessage.error(_error!, onRetry: _load, semanticsId: 'customer_notifications')
            : _rows == null
                ? const Center(child: CircularProgressIndicator())
                : _rows!.isEmpty
                    ? const MgEmptyNote('Nothing yet. You will see here when your bank acts on a report.', semanticsId: 'customer_notifications_empty')
                    : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        for (final n in _rows!)
                          _Notice(n),
                      ]),
      );
}

class _Notice extends StatelessWidget {
  const _Notice(this.n);
  final Map<String, dynamic> n;

  @override
  Widget build(BuildContext context) {
    final (color, icon) = switch (n['title']) {
      'Report verified' => (MgColors.verdigris, Icons.verified_outlined),
      'Report not accepted' => (MgColors.ink, Icons.info_outline),
      'Your bank replied' => (MgColors.thread, Icons.chat_bubble_outline),
      _ => (MgColors.ochre, Icons.outgoing_mail),
    };
    final unread = n['read'] != true;
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: MgColors.sheet, borderRadius: BorderRadius.circular(14), border: Border.all(color: unread ? color : MgColors.line)),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(color: color.withValues(alpha: 0.1), shape: BoxShape.circle),
          child: Icon(icon, size: 20, color: color),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${n['title']}', style: mgBody(15, MgColors.ink).copyWith(fontWeight: unread ? FontWeight.w700 : FontWeight.w500)),
            const SizedBox(height: 2),
            Text('${n['body']}', style: mgBody(14)),
            const SizedBox(height: 6),
            Text(_when(n['at']), style: mgBody(12)),
          ]),
        ),
      ]),
    );
  }
}

/// Questions and answers with the bank about one report.
class CustomerMessagesScreen extends StatefulWidget {
  const CustomerMessagesScreen({super.key, required this.reportRef});
  final String reportRef;

  @override
  State<CustomerMessagesScreen> createState() => _CustomerMessagesScreenState();
}

class _CustomerMessagesScreenState extends State<CustomerMessagesScreen> {
  final _text = TextEditingController();
  List<Map<String, dynamic>> _rows = [];
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _run(() async {});
  }

  Future<void> _run(Future<void> Function() step) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await step();
      final rows = await ApiService().customerMessages(widget.reportRef);
      if (mounted) setState(() => _rows = rows);
    } catch (e) {
      if (mounted) setState(() => _error = apiErrorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _bubble(Map<String, dynamic> m) {
    final bank = m['fromBank'] == true;
    return Align(
      alignment: bank ? Alignment.centerLeft : Alignment.centerRight,
      child: Container(
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.76),
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 8),
        decoration: BoxDecoration(
          color: bank ? MgColors.sheet : MgColors.ink,
          border: bank ? Border.all(color: MgColors.line) : null,
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(16),
            topRight: const Radius.circular(16),
            bottomLeft: Radius.circular(bank ? 4 : 16),
            bottomRight: Radius.circular(bank ? 16 : 4),
          ),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (bank) Text('Your bank', style: mgBody(12, MgColors.thread).copyWith(fontWeight: FontWeight.w700)),
          Text('${m['body']}', style: mgBody(15, bank ? MgColors.ink : Colors.white)),
          const SizedBox(height: 4),
          Text(_when(m['at']), style: mgBody(11, bank ? MgColors.slate : Colors.white.withValues(alpha: 0.6))),
        ]),
      ),
    );
  }

  void _send() => _run(() async {
        if (_text.text.trim().isEmpty) return;
        await ApiService().customerSendMessage(widget.reportRef, _text.text.trim());
        _text.clear();
      });

  @override
  Widget build(BuildContext context) => MgPage(
        title: 'Your bank',
        subtitle: widget.reportRef,
        measureBody: false,
        onRefresh: () => _run(() async {}),
        bottomBar: Padding(
          padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
          child: Container(
            decoration: const BoxDecoration(color: MgColors.sheet, border: Border(top: BorderSide(color: MgColors.line))),
            padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
            child: SafeArea(
              top: false,
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(_error!, style: mgBody(13, MgColors.seal))),
                Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Expanded(
                    child: testId('customer_message_input', TextField(
                      controller: _text,
                      style: authFieldText,
                      minLines: 1,
                      maxLines: 4,
                      inputFormatters: [LengthLimitingTextInputFormatter(2000)],
                      decoration: authFieldDecoration(hint: 'Write a message'),
                    )),
                  ),
                  const SizedBox(width: 6),
                  testId('customer_message_send', IconButton.filled(
                    tooltip: 'Send',
                    onPressed: _busy ? null : _send,
                    icon: const Icon(Icons.send_rounded, size: 20),
                  )),
                ]),
              ]),
            ),
          ),
        ),
        body: _rows.isEmpty
            ? Column(children: [
                const SizedBox(height: 24),
                const Icon(Icons.forum_outlined, size: 40, color: MgColors.slate),
                const SizedBox(height: 12),
                Text(_busy ? 'Loading' : 'Ask your bank about this report.', style: mgBody(14)),
              ])
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (final m in _rows) _bubble(m)]),
      );
}

/// Email consent, a copy of the customer's data, and asking for their details to be erased.
class CustomerPrivacySection extends StatefulWidget {
  const CustomerPrivacySection({super.key, required this.emailUpdates, required this.onChanged});
  final bool emailUpdates;
  final Future<void> Function() onChanged;

  @override
  State<CustomerPrivacySection> createState() => _CustomerPrivacySectionState();
}

class _CustomerPrivacySectionState extends State<CustomerPrivacySection> {
  String? _message;

  Future<void> _run(Future<void> Function() step) async {
    setState(() => _message = null);
    try {
      await step();
    } catch (e) {
      if (mounted) setState(() => _message = apiErrorText(e));
    }
  }

  Future<void> _erase() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Erase your details?'),
        content: const Text('Your name, email and phone are removed and the account closes. This cannot be undone. Reports you filed stay with the bank.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Ask to erase')),
        ],
      ),
    );
    if (ok != true) return;
    await _run(() async {
      await ApiService().customerRequestErasure();
      if (mounted) setState(() => _message = 'Sent. It waits while a report of yours is with the bank.');
    });
  }

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        testId('customer_privacy_email', Row(children: [
          Expanded(child: Text('Email me when something happens to a report (simulated)', style: mgBody(14))),
          Switch(value: widget.emailUpdates, onChanged: (v) => _run(() async {
                await ApiService().customerSetEmailUpdates(v);
                await widget.onChanged();
              })),
        ])),
        CustomerAction(
          icon: Icons.ios_share,
          label: 'Share my data',
          semanticsId: 'customer_privacy_export',
          onTap: () => _run(() async {
            final data = await ApiService().customerExport();
            await SharePlus.instance.share(ShareParams(
              files: [XFile.fromData(utf8.encode(const JsonEncoder.withIndent('  ').convert(data)), mimeType: 'application/json')],
              fileNameOverrides: ['mulegraph-my-data.json'],
            ));
          }),
        ),
        CustomerAction(icon: Icons.delete_outline, label: 'Ask to erase my details', color: MgColors.seal, semanticsId: 'customer_privacy_delete', onTap: _erase),
        if (_message != null) ...[const SizedBox(height: 12), testId('customer_privacy_message', Text(_message!, style: mgBody(14, MgColors.ink)))],
      ]);
}
