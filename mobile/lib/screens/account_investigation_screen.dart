import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import 'account_network_screen.dart';
import 'account_timeline_screen.dart';
import 'report_incident_screen.dart';
import '../widgets/test_ids.dart';

/// Everything known about one account from the payments data: how much it
/// collected and paid out, who paid it, who it paid, and its latest payments.
class AccountInvestigationScreen extends StatefulWidget {
  const AccountInvestigationScreen({super.key, required this.accountId});
  final String accountId;

  @override
  State<AccountInvestigationScreen> createState() => _AccountInvestigationScreenState();
}

class _AccountInvestigationScreenState extends State<AccountInvestigationScreen> {
  final _api = ApiService();
  _AccountData? _data;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final results = await Future.wait([
        _api.fetchAccount(widget.accountId),
        _api.fetchAccountNetwork(widget.accountId),
        _api.fetchAccountTimeline(widget.accountId, limit: 8),
      ]);
      if (!mounted) return;
      setState(() => _data = _AccountData.from(
            widget.accountId,
            results[0] as Map<String, dynamic>,
            (results[1] as List).cast<Map<String, dynamic>>(),
            (results[2] as List).cast<Map<String, dynamic>>(),
          ));
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }

  Future<void> _shareReport(_AccountData d) async {
    String people(List<_Counterparty> list) => list.isEmpty
        ? '  none'
        : list.take(3).map((c) => '  ${c.id}  ${formatRupees(c.total)}').join('\n');
    final now = DateTime.now();
    final user = FirebaseAuth.instance.currentUser;
    final name = user?.displayName?.trim();
    final sharedBy = [
      if (name != null && name.isNotEmpty) name,
      if (user?.email != null) (name != null && name.isNotEmpty) ? '(${user!.email})' : user!.email!,
    ].join(' ');
    final lines = [
      'MuleGraph account report',
      'Account: ${widget.accountId}',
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
    final result =
        await SharePlus.instance.share(ShareParams(text: lines.join('\n'), subject: 'Account report: ${widget.accountId}'));
    if (result.status != ShareResultStatus.dismissed) ApiService().logActivity('share_report', target: widget.accountId);
  }

  void _open(String accountId) {
    if (accountId == widget.accountId) return;
    Navigator.push(context, MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: accountId)));
  }

  @override
  Widget build(BuildContext context) {
    final d = _data;
    return MgPage(
      title: widget.accountId,
      titleId: 'account_investigation_title',
      backId: 'account_investigation_back',
      subtitle: d == null ? null : (d.upiId ?? 'No UPI ID on record'),
      onRefresh: _load,
      header: d == null || d.totalPayments == 0 ? null : _Summary(data: d),
      body: _buildBody(d),
    );
  }

  Widget _buildBody(_AccountData? d) {
    if (_error != null && d == null) {
      return MgMessage.error(_error!, onRetry: _load, semanticsId: 'account_investigation_error');
    }
    if (d == null) return const MgSkeleton(rows: 4);
    if (d.totalPayments == 0) {
      return const MgMessage(
        icon: Icons.search_off,
        title: 'No payments for this account',
        body: 'This ID has not sent or received any payment in the data. Check the ID and try again.',
        semanticsId: 'account_investigation_no_payments',
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: MgButton(
                label: 'Open a case',
                semanticsId: 'account_investigation_open_case',
                icon: Icons.add,
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => ReportIncidentScreen(suspectAccountId: widget.accountId)),
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: MgButton(
                label: 'Network',
                semanticsId: 'account_investigation_network',
                icon: Icons.hub_outlined,
                secondary: true,
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => AccountNetworkScreen(accountId: widget.accountId)),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        MgPanel(children: [
          testId('account_investigation_timeline', _LinkRow(
            icon: Icons.timeline,
            title: 'Timeline',
            detail: 'Every payment in and out, day by day',
            onTap: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => AccountTimelineScreen(accountId: widget.accountId)),
            ),
          )),
          testId('account_investigation_share_report', _LinkRow(
            icon: Icons.ios_share,
            title: 'Share report',
            detail: 'Send a summary by WhatsApp, email and more',
            onTap: () => _shareReport(d),
          )),
        ]),
        const SizedBox(height: 28),
        MgSectionTitle('Who paid it', '${formatCount(d.uniqueSenders)} ${d.uniqueSenders == 1 ? 'account' : 'accounts'}, largest first'),
        if (d.payers.isEmpty)
          const MgEmptyNote('Nobody has paid this account.', semanticsId: 'account_investigation_payers_empty')
        else
          MgPanel(children: [
            for (final c in d.payers.take(6))
              testId('account_investigation_payer_${c.id}', _CounterpartyRow(c, onTap: () => _open(c.id))),
          ]),
        const SizedBox(height: 28),
        MgSectionTitle('Who it paid', '${formatCount(d.uniqueReceivers)} ${d.uniqueReceivers == 1 ? 'account' : 'accounts'}, largest first'),
        if (d.payees.isEmpty)
          const MgEmptyNote('This account has not paid anyone.', semanticsId: 'account_investigation_payees_empty')
        else
          MgPanel(children: [
            for (final c in d.payees.take(6))
              testId('account_investigation_payee_${c.id}', _CounterpartyRow(c, onTap: () => _open(c.id))),
          ]),
        const SizedBox(height: 28),
        const MgSectionTitle('Latest payments'),
        MgPanel(children: [
          for (final t in d.timeline)
            AccountPaymentRow(
                tx: t,
                accountId: widget.accountId,
                onTap: _open,
                semanticsId: 'account_investigation_payment_row_${t['transaction_id']}'),
        ]),
        const SizedBox(height: 28),
        MgPanel(children: [
          if (d.firstSeen != null)
            MgFactRow('First payment', dateTimeLabel(d.firstSeen!), semanticsId: 'account_investigation_fact_first_payment'),
          if (d.lastSeen != null)
            MgFactRow('Last payment', dateTimeLabel(d.lastSeen!), semanticsId: 'account_investigation_fact_last_payment'),
          MgFactRow('Payments', formatCount(d.totalPayments), semanticsId: 'account_investigation_fact_payments'),
        ]),
      ],
    );
  }
}

class _AccountData {
  _AccountData({
    required this.upiId,
    required this.received,
    required this.sent,
    required this.totalPayments,
    required this.uniqueSenders,
    required this.uniqueReceivers,
    required this.firstSeen,
    required this.lastSeen,
    required this.payers,
    required this.payees,
    required this.timeline,
    required this.score,
    required this.tier,
    required this.reasons,
  });

  factory _AccountData.from(
    String id,
    Map<String, dynamic> account,
    List<Map<String, dynamic>> edges,
    List<Map<String, dynamic>> timeline,
  ) {
    final stats = (account['stats'] as Map<String, dynamic>?) ?? {};
    // Edges can be one per payment; add them up per counterparty.
    final paidIn = <String, _Counterparty>{};
    final paidOut = <String, _Counterparty>{};
    void add(Map<String, _Counterparty> into, Map<String, dynamic> other, double total, int? payments) {
      final key = other['id'].toString();
      final prev = into[key];
      into[key] = prev == null
          ? _Counterparty(key, other['label']?.toString(), total, payments)
          : _Counterparty(
              key,
              prev.label ?? other['label']?.toString(),
              prev.total + total,
              prev.payments == null && payments == null ? null : (prev.payments ?? 0) + (payments ?? 0),
            );
    }

    for (final e in edges) {
      final source = e['source'] as Map<String, dynamic>;
      final target = e['target'] as Map<String, dynamic>;
      // Neo4j edges carry "₹1234" in amount; PostgreSQL edges also carry total and payments.
      final total = e['total'] != null
          ? toDouble(e['total'])
          : toDouble(e['amount']?.toString().replaceAll(RegExp(r'[^0-9.]'), ''));
      final payments = (e['payments'] as num?)?.toInt();
      if (target['id'] == id && source['id'] != id) {
        add(paidIn, source, total, payments);
      } else if (source['id'] == id && target['id'] != id) {
        add(paidOut, target, total, payments);
      }
    }
    final payers = paidIn.values.toList();
    final payees = paidOut.values.toList();
    payers.sort((a, b) => b.total.compareTo(a.total));
    payees.sort((a, b) => b.total.compareTo(a.total));
    final risk = account['risk'] as Map<String, dynamic>?;
    return _AccountData(
      upiId: account['upi_id'] as String?,
      received: toDouble(stats['total_inflow']),
      sent: toDouble(stats['total_outflow']),
      totalPayments: (stats['total_tx'] as num?)?.toInt() ?? 0,
      uniqueSenders: (stats['unique_senders'] as num?)?.toInt() ?? 0,
      uniqueReceivers: (stats['unique_receivers'] as num?)?.toInt() ?? 0,
      firstSeen: parseTime(account['first_seen']),
      lastSeen: parseTime(account['last_seen']),
      payers: payers,
      payees: payees,
      timeline: timeline,
      score: (risk?['score'] as num?)?.toInt(),
      tier: risk?['tier'] as String?,
      reasons: ((risk?['reasons'] as List?) ?? const []).map((r) => r.toString()).toList(),
    );
  }

  final String? upiId;
  final double received;
  final double sent;
  final int totalPayments;
  final int uniqueSenders;
  final int uniqueReceivers;
  final DateTime? firstSeen;
  final DateTime? lastSeen;
  final List<_Counterparty> payers;
  final List<_Counterparty> payees;
  final List<Map<String, dynamic>> timeline;

  /// Suspect score from the server (account_risk); null until the next refresh picks the account up.
  final int? score;
  final String? tier;
  final List<String> reasons;

  int get passThrough => passThroughPercent(received, sent);
}

class _Counterparty {
  _Counterparty(this.id, this.label, this.total, this.payments);
  final String id;
  final String? label;
  final double total;
  final int? payments;
}

/// Plain-language verdict plus the three figures it is based on.
class _Summary extends StatelessWidget {
  const _Summary({required this.data});
  final _AccountData data;

  @override
  Widget build(BuildContext context) {
    final d = data;
    final muted = Colors.white.withValues(alpha: 0.6);
    final sentence = d.received == 0
        ? 'Has only sent money: ${formatRupees(d.sent)} to ${formatCount(d.uniqueReceivers)} accounts.'
        : 'Paid out ${d.passThrough}% of the ${formatRupees(d.received)} it collected from '
            '${formatCount(d.uniqueSenders)} account${d.uniqueSenders == 1 ? '' : 's'}.';

    Widget figure(String value, String label, String id) => Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: testId(id, Text(value, style: mgDisplay(20, Colors.white))),
              ),
              const SizedBox(height: 2),
              Text(label, style: mgBody(12, muted)),
            ],
          ),
        );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (d.score != null) ...[
          Row(
            children: [
              Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  color: d.tier == 'high' ? MgColors.signal : Colors.white.withValues(alpha: d.tier == 'medium' ? 0.8 : 0.4),
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 8),
              Flexible(
                child: testId('account_investigation_risk', Text(
                  '${tierLabel(d.tier!)}, score ${d.score} of 100',
                  style: mgBody(14, d.tier == 'high' ? MgColors.signal : Colors.white).copyWith(fontWeight: FontWeight.w700),
                )),
              ),
            ],
          ),
          for (final r in d.reasons)
            Padding(
              padding: const EdgeInsets.only(left: 16, top: 4),
              child: Text(r, style: mgBody(14, muted)),
            ),
          const SizedBox(height: 12),
        ],
        testId('account_investigation_summary', Text(sentence, style: mgBody(16, Colors.white))),
        const SizedBox(height: 18),
        Row(
          children: [
            figure(formatRupees(d.received), 'Received', 'account_investigation_received'),
            figure(formatRupees(d.sent), 'Paid out', 'account_investigation_paid_out'),
            figure(formatCount(d.totalPayments), 'Payments', 'account_investigation_payments'),
          ],
        ),
      ],
    );
  }
}

class _CounterpartyRow extends StatelessWidget {
  const _CounterpartyRow(this.c, {required this.onTap});
  final _Counterparty c;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final hasLabel = c.label != null && c.label != c.id;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 13, 10, 13),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(hasLabel ? c.label! : c.id,
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600)),
                  if (hasLabel) ...[
                    const SizedBox(height: 2),
                    Text(c.id, maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(12, MgColors.slate)),
                  ],
                ],
              ),
            ),
            const SizedBox(width: 12),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(formatRupees(c.total), style: mgDisplay(16)),
                if (c.payments != null)
                  Text('${c.payments} payment${c.payments == 1 ? '' : 's'}', style: mgBody(12)),
              ],
            ),
            const SizedBox(width: 4),
            const Icon(Icons.chevron_right, color: MgColors.slate, size: 20),
          ],
        ),
      ),
    );
  }
}

/// One row with an icon, a title and a line of detail, opening something else.
class _LinkRow extends StatelessWidget {
  const _LinkRow({required this.icon, required this.title, required this.detail, required this.onTap});
  final IconData icon;
  final String title;
  final String detail;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 13, 10, 13),
          child: Row(
            children: [
              Icon(icon, size: 20, color: MgColors.slate),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600)),
                    Text(detail, maxLines: 2, overflow: TextOverflow.ellipsis, style: mgBody(13)),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right, color: MgColors.slate, size: 20),
            ],
          ),
        ),
      );
}

/// A payment seen from one account: in or out, the other account, amount and time.
class AccountPaymentRow extends StatelessWidget {
  const AccountPaymentRow(
      {super.key, required this.tx, required this.accountId, required this.onTap, this.showClock = false, this.semanticsId});
  final Map<String, dynamic> tx;
  final String accountId;
  final ValueChanged<String> onTap;
  final String? semanticsId; // QA only
  /// Exact clock time instead of "3 h ago" (used where rows are grouped by day).
  final bool showClock;

  @override
  Widget build(BuildContext context) {
    final incoming = tx['receiver_id'] == accountId;
    final other = (incoming ? tx['sender_id'] : tx['receiver_id']).toString();
    final time = parseTime(tx['timestamp']);
    return testId(semanticsId, InkWell(
      onTap: () => onTap(other),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
        child: Row(
          children: [
            Icon(incoming ? Icons.south_west : Icons.north_east, size: 18, color: MgColors.slate),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(incoming ? 'From' : 'To', style: mgBody(12)),
                  Text(other, maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(14)),
                ],
              ),
            ),
            const SizedBox(width: 12),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text('${incoming ? '+' : '−'}${formatRupees(toDouble(tx['amount']))}', style: mgDisplay(16)),
                if (time != null) Text(showClock ? clockTime(time) : relativeTime(time), style: mgBody(12)),
              ],
            ),
          ],
        ),
      ),
    ));
  }
}
