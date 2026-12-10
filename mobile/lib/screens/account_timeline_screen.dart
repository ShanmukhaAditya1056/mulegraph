import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';
import '../widgets/test_ids.dart';

/// An account's latest payments in and out, grouped by day, with how often money
/// is sent on within an hour and the busiest hour.
class AccountTimelineScreen extends StatefulWidget {
  const AccountTimelineScreen({super.key, required this.accountId});
  final String accountId;

  @override
  State<AccountTimelineScreen> createState() => _AccountTimelineScreenState();
}

class _AccountTimelineScreenState extends State<AccountTimelineScreen> {
  static const _limit = 300;
  static const _burst = 5; // payments in one hour, same threshold as the suspect score

  List<Map<String, dynamic>>? _payments;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final rows = (await ApiService().fetchAccountTimeline(widget.accountId, limit: _limit)).cast<Map<String, dynamic>>();
      if (!mounted) return;
      setState(() => _payments = rows);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }

  void _open(String accountId) {
    if (accountId == widget.accountId) return;
    Navigator.push(context, MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: accountId)));
  }

  @override
  Widget build(BuildContext context) {
    final p = _payments;
    return MgPage(
      title: 'Timeline',
      titleId: 'account_timeline_title',
      backId: 'account_timeline_back',
      subtitle: p == null
          ? widget.accountId
          : p.length >= _limit
              ? '${widget.accountId}, latest $_limit payments'
              : widget.accountId,
      onRefresh: _load,
      body: _buildBody(p),
    );
  }

  Widget _buildBody(List<Map<String, dynamic>>? payments) {
    if (_error != null && payments == null) {
      return MgMessage.error(_error!, onRetry: _load, semanticsId: 'account_timeline_error');
    }
    if (payments == null) return const MgSkeleton(rows: 5);
    if (payments.isEmpty) {
      return const MgMessage(
        icon: Icons.timeline,
        title: 'No payments for this account',
        body: 'This ID has not sent or received any payment in the data.',
        semanticsId: 'account_timeline_empty',
      );
    }

    final stats = _Stats.of(payments, widget.accountId);
    final days = <String, List<Map<String, dynamic>>>{};
    for (final t in payments) {
      final time = parseTime(t['timestamp']);
      days.putIfAbsent(time == null ? 'Unknown date' : longDate(time), () => []).add(t);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (stats.peakCount >= _burst) ...[
          testId('account_timeline_burst_banner', Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: MgColors.signal.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: MgColors.signal.withValues(alpha: 0.6)),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.bolt, size: 20, color: MgColors.signalText),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Burst of activity: ${stats.peakCount} payments within one hour on ${dateTimeLabel(stats.peakHour!)}.',
                    style: mgBody(14, MgColors.ink),
                  ),
                ),
              ],
            ),
          )),
          const SizedBox(height: 16),
        ],
        MgPanel(children: [
          MgFactRow('Payments in', '${formatCount(stats.incoming)}, ${formatRupees(stats.received)}',
              semanticsId: 'account_timeline_fact_payments_in'),
          MgFactRow('Payments out', '${formatCount(stats.outgoing)}, ${formatRupees(stats.sent)}',
              semanticsId: 'account_timeline_fact_payments_out'),
          if (stats.incoming > 0 && stats.outgoing > 0)
            MgFactRow(
              'Sent on within an hour',
              stats.quickHolds.isEmpty
                  ? 'Never'
                  : '${stats.quickHolds.length} of ${stats.incoming} payments in, usually after '
                      '${formatMinutes(stats.medianQuickHold)}',
              semanticsId: 'account_timeline_fact_sent_within_hour',
            ),
          if (stats.peakHour != null)
            MgFactRow('Busiest hour', '${stats.peakCount} payment${stats.peakCount == 1 ? '' : 's'}, ${dateTimeLabel(stats.peakHour!)}',
                semanticsId: 'account_timeline_fact_busiest_hour'),
        ]),
        for (final (i, entry) in days.entries.indexed) ...[
          const SizedBox(height: 24),
          testId('account_timeline_day_$i',
              MgSectionTitle(entry.key, '${entry.value.length} payment${entry.value.length == 1 ? '' : 's'}')),
          MgPanel(children: [
            for (final t in entry.value)
              AccountPaymentRow(
                  tx: t,
                  accountId: widget.accountId,
                  onTap: _open,
                  showClock: true,
                  semanticsId: 'account_timeline_payment_row_${t['transaction_id']}'),
          ]),
        ],
      ],
    );
  }
}

class _Stats {
  _Stats({
    required this.incoming,
    required this.outgoing,
    required this.received,
    required this.sent,
    required this.quickHolds,
    required this.peakHour,
    required this.peakCount,
  });

  /// [payments] are newest first.
  factory _Stats.of(List<Map<String, dynamic>> payments, String accountId) {
    var incoming = 0, outgoing = 0;
    var received = 0.0, sent = 0.0;
    final byHour = <DateTime, int>{};
    final holds = <double>[];
    DateTime? nextOut; // the soonest outgoing payment after the current row (walking oldest-ward)

    for (final t in payments) {
      final time = parseTime(t['timestamp']);
      final isIn = t['receiver_id'] == accountId;
      if (isIn) {
        incoming++;
        received += toDouble(t['amount']);
        // Money sent on within 60 minutes: the same rule as the suspect score.
        if (time != null && nextOut != null) {
          final minutes = nextOut.difference(time).inSeconds / 60;
          if (minutes >= 0 && minutes <= 60) holds.add(minutes);
        }
      } else {
        outgoing++;
        sent += toDouble(t['amount']);
        if (time != null) nextOut = time;
      }
      if (time != null) {
        final hour = DateTime(time.year, time.month, time.day, time.hour);
        byHour[hour] = (byHour[hour] ?? 0) + 1;
      }
    }

    holds.sort();
    MapEntry<DateTime, int>? peak;
    for (final e in byHour.entries) {
      if (peak == null || e.value > peak.value) peak = e;
    }
    return _Stats(
      incoming: incoming,
      outgoing: outgoing,
      received: received,
      sent: sent,
      quickHolds: holds,
      peakHour: peak?.key,
      peakCount: peak?.value ?? 0,
    );
  }

  final int incoming;
  final int outgoing;
  final double received;
  final double sent;
  /// Minutes until money left, for each payment in that was sent on within an hour (sorted).
  final List<double> quickHolds;

  /// Median of [quickHolds], averaging the middle two like the server's percentile_cont(0.5).
  double get medianQuickHold {
    final n = quickHolds.length, mid = n ~/ 2;
    return n.isOdd ? quickHolds[mid] : (quickHolds[mid - 1] + quickHolds[mid]) / 2;
  }
  final DateTime? peakHour;
  final int peakCount;
}
