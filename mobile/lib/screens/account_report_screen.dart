import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';
import 'account_investigation_screen.dart';

/// One page an investigator can read or share: the server's suspect score and
/// reasons, the money that went through the account, and who it dealt with most.
/// Built from data the investigation screen already loaded, so it makes no API call.
class AccountReportScreen extends StatefulWidget {
  const AccountReportScreen({super.key, required this.accountId, required this.data});
  final String accountId;
  final AccountData data;

  @override
  State<AccountReportScreen> createState() => _AccountReportScreenState();
}

class _AccountReportScreenState extends State<AccountReportScreen> {
  final _generated = DateTime.now();

  @override
  Widget build(BuildContext context) {
    final d = widget.data;
    return MgPage(
      title: 'Investigation report',
      titleId: 'account_report_title',
      backId: 'account_report_back',
      subtitle: d.upiId == null ? widget.accountId : '${widget.accountId}\n${d.upiId}',
      bottomBar: SafeArea(
        top: false,
        child: Container(
          color: MgColors.paper,
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
          child: MgButton(
            label: 'Share report',
            icon: Icons.ios_share,
            semanticsId: 'account_report_share',
            onPressed: () => shareAccountReport(widget.accountId, d),
          ),
        ),
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Verdict(data: d),
          if (d.score != null) ...[
            const SizedBox(height: 28),
            const MgSectionTitle('Reasons for the score'),
            if (d.reasons.isEmpty)
              const MgEmptyNote('The server gave no reasons for this score.', semanticsId: 'account_report_reasons_empty')
            else
              MgPanel(children: [
                for (var i = 0; i < d.reasons.length; i++)
                  testId('account_report_reason_$i', Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
                    child: Text(d.reasons[i], style: mgBody(15, MgColors.ink)),
                  )),
              ]),
          ],
          const SizedBox(height: 28),
          const MgSectionTitle('Money'),
          MgPanel(children: [
            MgFactRow('Received', '${formatRupees(d.received)} from ${_accounts(d.uniqueSenders)}',
                semanticsId: 'account_report_fact_received'),
            MgFactRow('Paid out', '${formatRupees(d.sent)} to ${_accounts(d.uniqueReceivers)}',
                semanticsId: 'account_report_fact_paid_out'),
            if (d.received > 0)
              MgFactRow('Passed on', '${d.passThrough}% of what came in', semanticsId: 'account_report_fact_pass_through'),
            MgFactRow('Payments', formatCount(d.totalPayments), semanticsId: 'account_report_fact_payments'),
            if (d.firstSeen != null)
              MgFactRow('First payment', dateTimeLabel(d.firstSeen!), semanticsId: 'account_report_fact_first_payment'),
            if (d.lastSeen != null)
              MgFactRow('Last payment', dateTimeLabel(d.lastSeen!), semanticsId: 'account_report_fact_last_payment'),
          ]),
          const SizedBox(height: 28),
          const MgSectionTitle('Largest payers', 'Top 5 by amount'),
          _People(people: d.payers, idPrefix: 'account_report_payer_',
              empty: const MgEmptyNote('Nobody has paid this account.', semanticsId: 'account_report_payers_empty')),
          const SizedBox(height: 28),
          const MgSectionTitle('Largest payees', 'Top 5 by amount'),
          _People(people: d.payees, idPrefix: 'account_report_payee_',
              empty: const MgEmptyNote('This account has not paid anyone.', semanticsId: 'account_report_payees_empty')),
          const SizedBox(height: 28),
          testId('account_report_generated', Text(
            'Generated ${dateTimeLabel(_generated)} from the payments data.\nConfidential: for fraud investigation only.',
            style: mgBody(13),
          )),
        ],
      ),
    );
  }
}

String _accounts(int n) => '${formatCount(n)} ${n == 1 ? 'account' : 'accounts'}';

/// The server's suspect score, or a plain note that there isn't one yet. Never a made-up number.
class _Verdict extends StatelessWidget {
  const _Verdict({required this.data});
  final AccountData data;

  @override
  Widget build(BuildContext context) {
    final d = data;
    if (d.score == null) {
      return MgPanel(children: [
        testId('account_report_not_scored', Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Not scored yet', style: mgDisplay(17)),
              const SizedBox(height: 4),
              Text('The suspect score is worked out on the server\'s next refresh. The figures below are from the payments data.',
                  style: mgBody(14)),
            ],
          ),
        )),
      ]);
    }
    final tier = d.tier ?? 'low';
    return MgPanel(children: [
      Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            MgScoreBadge(score: d.score!, tier: tier, size: 52),
            const SizedBox(width: 14),
            Expanded(
              child: testId('account_report_score', Text(
                '${tierLabel(tier)}, score ${d.score} of 100',
                style: mgBody(16, tier == 'high' ? MgColors.signalText : MgColors.ink).copyWith(fontWeight: FontWeight.w700),
              )),
            ),
          ],
        ),
      ),
    ]);
  }
}

class _People extends StatelessWidget {
  const _People({required this.people, required this.idPrefix, required this.empty});
  final List<Counterparty> people;
  final String idPrefix;
  final Widget empty;

  @override
  Widget build(BuildContext context) {
    if (people.isEmpty) return empty;
    return MgPanel(children: [
      for (final c in people.take(5))
        testId('$idPrefix${c.id}', Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
          child: Row(
            children: [
              Expanded(child: Text(c.id, maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(14))),
              const SizedBox(width: 12),
              Text(formatRupees(c.total), style: mgDisplay(16)),
            ],
          ),
        )),
    ]);
  }
}

/// The plain-text report that "Share report" sends.
List<String> accountReportLines(String accountId, AccountData d, {required DateTime now, required String sharedBy}) {
  String people(List<Counterparty> list) =>
      list.isEmpty ? '  none' : list.take(3).map((c) => '  ${c.id}  ${formatRupees(c.total)}').join('\n');
  return [
    'MuleGraph account report',
    'Account: $accountId',
    if (d.upiId != null) 'UPI ID: ${d.upiId}',
    '',
    if (d.score != null) '${tierLabel(d.tier!)}: score ${d.score} of 100',
    for (final r in d.reasons) '- $r',
    if (d.score != null) '',
    'Received: ${formatRupees(d.received)} from ${formatCount(d.uniqueSenders)} accounts',
    'Paid out: ${formatRupees(d.sent)} to ${formatCount(d.uniqueReceivers)} accounts',
    'Payments: ${formatCount(d.totalPayments)}',
    if (d.firstSeen != null) 'First payment: ${dateTimeLabel(d.firstSeen!)}',
    if (d.lastSeen != null) 'Last payment: ${dateTimeLabel(d.lastSeen!)}',
    '',
    'Largest payers:',
    people(d.payers),
    'Largest payees:',
    people(d.payees),
    '',
    'Generated ${dateTimeLabel(now)} from the payments data.',
    '',
    'Shared by $sharedBy on ${dateTimeLabel(now)}.',
    'Confidential: for fraud investigation only.',
  ];
}

/// Opens the phone's share sheet with the report; logs it unless the sheet was dismissed.
Future<void> shareAccountReport(String accountId, AccountData d) async {
  final user = FirebaseAuth.instance.currentUser;
  final name = user?.displayName?.trim();
  final sharedBy = [
    if (name != null && name.isNotEmpty) name,
    if (user?.email != null) (name != null && name.isNotEmpty) ? '(${user!.email})' : user!.email!,
  ].join(' ');
  final lines = accountReportLines(accountId, d, now: DateTime.now(), sharedBy: sharedBy);
  final result =
      await SharePlus.instance.share(ShareParams(text: lines.join('\n'), subject: 'Account report: $accountId'));
  if (result.status != ShareResultStatus.dismissed) ApiService().logActivity('share_report', target: accountId);
}
