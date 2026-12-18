import 'package:flutter/material.dart';

import '../screens/customer_home.dart' show inr;
import 'mg_ui.dart';
import 'test_ids.dart';

/// A numbered card that groups one part of a long form.
class CustomerSection extends StatelessWidget {
  const CustomerSection({super.key, required this.title, required this.children, this.step});
  final String title;
  final int? step;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
        decoration: BoxDecoration(color: MgColors.sheet, borderRadius: BorderRadius.circular(14), border: Border.all(color: MgColors.line)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            if (step != null) ...[
              Container(
                width: 26,
                height: 26,
                alignment: Alignment.center,
                decoration: const BoxDecoration(color: MgColors.ink, shape: BoxShape.circle),
                child: Text('$step', style: mgBody(13, Colors.white).copyWith(fontWeight: FontWeight.w700)),
              ),
              const SizedBox(width: 10),
            ],
            Expanded(child: Text(title, style: mgDisplay(17))),
          ]),
          const SizedBox(height: 16),
          ...children,
        ]),
      );
}

/// A full-width row that does one thing when tapped.
class CustomerAction extends StatelessWidget {
  const CustomerAction({super.key, required this.icon, required this.label, required this.onTap, this.color = MgColors.ink, this.semanticsId});
  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final Color color;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) => testId(semanticsId, InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Row(children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(color: color.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(10)),
              child: Icon(icon, size: 20, color: color),
            ),
            const SizedBox(width: 12),
            Expanded(child: Text(label, style: mgBody(15, color))),
            const Icon(Icons.chevron_right, color: MgColors.slate),
          ]),
        ),
      ));
}

/// The totals shown on the ink header of "My reports".
class ReportSummary extends StatelessWidget {
  const ReportSummary(this.reports, {super.key});
  final List<Map<String, dynamic>> reports;

  @override
  Widget build(BuildContext context) {
    int count(String status) => reports.where((r) => r['status'] == status).length;
    final total = reports
        .where((r) => r['status'] != 'withdrawn')
        .fold<num>(0, (sum, r) => sum + ((r['amount'] as num?) ?? 0));
    Widget stat(String label, int n) => Expanded(
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 12),
            decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.07), borderRadius: BorderRadius.circular(12)),
            child: Column(children: [
              Text('$n', style: mgDisplay(22, Colors.white)),
              const SizedBox(height: 2),
              Text(label, style: mgBody(12, Colors.white.withValues(alpha: 0.68))),
            ]),
          ),
        );
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('AMOUNT REPORTED', style: mgBody(11, Colors.white.withValues(alpha: 0.6)).copyWith(letterSpacing: 1.4)),
      const SizedBox(height: 2),
      FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(inr(total), style: mgDisplay(34, Colors.white))),
      const SizedBox(height: 14),
      Row(children: [
        stat('Reports', reports.length),
        const SizedBox(width: 8),
        stat('Waiting', count('received')),
        const SizedBox(width: 8),
        stat('Verified', count('verified')),
      ]),
    ]);
  }
}

/// One report: where it stands, as a three-step track, then what the customer can do.
class ReportCard extends StatelessWidget {
  const ReportCard({super.key, required this.report, required this.statusText, required this.onMessages, required this.onWithdraw});
  final Map<String, dynamic> report;
  final String statusText;
  final VoidCallback onMessages;
  final VoidCallback onWithdraw;

  @override
  Widget build(BuildContext context) {
    final r = report;
    final status = r['status'];
    final (color, icon) = switch (status) {
      'verified' => (MgColors.verdigris, Icons.verified_outlined),
      'received' => (MgColors.ochre, Icons.hourglass_top),
      'withdrawn' => (MgColors.slate, Icons.undo),
      _ => (MgColors.ink, Icons.info_outline),
    };
    final decided = status == 'verified' || status == 'not_accepted';
    final sent = DateTime.tryParse('${r['submittedAt']}')?.toLocal();
    final last = switch (status) { 'verified' => 'Verified', 'not_accepted' => 'Not accepted', 'withdrawn' => 'Withdrawn', _ => 'Decision' };

    Widget dot(bool on) => Container(
          width: 12,
          height: 12,
          decoration: BoxDecoration(shape: BoxShape.circle, color: on ? color : Colors.transparent, border: Border.all(color: on ? color : MgColors.line, width: 2)),
        );
    Widget bar(bool on) => Expanded(child: Container(height: 2, color: on ? color : MgColors.line));
    Widget label(String text, TextAlign align, bool on) =>
        Expanded(child: Text(text, textAlign: align, style: mgBody(11, on ? MgColors.ink : MgColors.slate)));

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: MgColors.sheet,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: MgColors.line),
        boxShadow: [BoxShadow(color: MgColors.ink.withValues(alpha: 0.06), blurRadius: 16, offset: const Offset(0, 6))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Container(height: 4, color: color),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Icon(icon, size: 18, color: color),
              const SizedBox(width: 8),
              Expanded(child: Text(statusText, style: mgBody(13, color).copyWith(fontWeight: FontWeight.w700))),
            ]),
            const SizedBox(height: 12),
            FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(inr(r['amount'] as num?), style: mgDisplay(28))),
            const SizedBox(height: 2),
            Text('to ${r['bank']}${sent == null ? '' : ' · ${sent.day}/${sent.month}/${sent.year}'}', style: mgBody(13)),
            const SizedBox(height: 14),
            Row(children: [dot(true), bar(true), dot(status != 'withdrawn'), bar(decided), dot(decided || status == 'withdrawn')]),
            const SizedBox(height: 6),
            Row(children: [
              label('Sent', TextAlign.left, true),
              label('Bank checking', TextAlign.center, status != 'withdrawn'),
              label(last, TextAlign.right, decided || status == 'withdrawn'),
            ]),
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: MgColors.paper, borderRadius: BorderRadius.circular(10)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                testId('customer_report_${r['ref']}', Text('${r['ref']}', style: mgMono(13))),
                const SizedBox(height: 4),
                Text('UTR ${r['utr']}', style: mgMono(12, MgColors.slate)),
                if ((r['files'] as num? ?? 0) > 0) ...[
                  const SizedBox(height: 4),
                  Text('${r['files']} file${r['files'] == 1 ? '' : 's'} attached', style: mgBody(12)),
                ],
              ]),
            ),
            const SizedBox(height: 6),
            Wrap(alignment: WrapAlignment.spaceBetween, children: [
              testId('customer_messages_${r['ref']}', TextButton.icon(
                onPressed: onMessages,
                icon: const Icon(Icons.chat_bubble_outline, size: 18),
                label: const Text('Messages with your bank'),
              )),
              if (r['canWithdraw'] == true) TextButton(onPressed: onWithdraw, child: const Text('Withdraw this report')),
            ]),
          ]),
        ),
      ]),
    );
  }
}
