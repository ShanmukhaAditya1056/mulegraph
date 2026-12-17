import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import '../services/access.dart';
import 'account_investigation_screen.dart';
import 'actions_view.dart';
import 'queue_view.dart';
import '../widgets/test_ids.dart';

/// "Alerts" tab: mule signals computed from the payments data by the API.
///  - Fast cash-out: money sent on within an hour of arriving.
///  - Pass-through: collects from 5+ senders and pays out 80% or more.
class AlertListScreen extends StatefulWidget {
  const AlertListScreen({super.key});

  @override
  State<AlertListScreen> createState() => _AlertListScreenState();
}

enum _Filter { all, fastCashOut, passThrough }

enum _View { queue, signals, actions }

class _AlertListScreenState extends State<AlertListScreen> {
  final _access = MyAccess.instance;
  _View? _view;

  // The bank desk has no alerts to read; it sees its approved requests. Everyone else starts on the queue.
  List<_View> get _views => [
        if (_access.canReadCases) _View.queue,
        if (!_access.isBankDesk) _View.signals,
        if (_access.isSupervisor || _access.isBankDesk) _View.actions,
      ];

  List<Map<String, dynamic>>? _alerts;
  Object? _error;
  _Filter _filter = _Filter.all;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final alerts = (await ApiService().fetchSignals()).cast<Map<String, dynamic>>();
      if (!mounted) return;
      setState(() {
        _alerts = alerts;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }


  Widget _viewPicker(List<_View> views, _View current) => MgSegmented<_View>(
        options: [
          for (final v in views) (v, switch (v) { _View.queue => 'Queue', _View.signals => 'Signals', _View.actions => 'Bank actions' }),
        ],
        selected: current,
        onChanged: (v) => setState(() => _view = v),
        semanticsIdOf: (v) => 'alerts_view_${v.name}',
      );

  @override
  Widget build(BuildContext context) {
    final views = _views;
    final view = views.contains(_view) ? _view! : views.first;
    if (view != _View.signals) {
      return MgPage(
        title: 'Alerts',
        subtitle: view == _View.queue ? 'One alert per account, highest priority first.' : 'Requests to hold or release money.',
        body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          _viewPicker(views, view),
          const SizedBox(height: 20),
          view == _View.queue ? const QueueView() : const ActionsView(),
        ]),
      );
    }
    final alerts = _alerts;
    final shown = alerts?.where((a) => switch (_filter) {
          _Filter.all => true,
          _Filter.fastCashOut => a['kind'] == 'fast_cash_out',
          _Filter.passThrough => a['kind'] == 'pass_through',
        }).toList();
    return MgPage(
      title: 'Alerts',
      subtitle: alerts == null
          ? 'Accounts whose payments look like mule activity.'
          : '${_accountCount(alerts)} ${_accountCount(alerts) == 1 ? 'account' : 'accounts'} whose payments look like mule activity, newest first.',
      onRefresh: _load,
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (views.length > 1) ...[_viewPicker(views, view), const SizedBox(height: 20)],
          MgSegmented<_Filter>(
            options: const [
              (_Filter.all, 'All'),
              (_Filter.fastCashOut, 'Fast cash-out'),
              (_Filter.passThrough, 'Pass-through'),
            ],
            selected: _filter,
            onChanged: (f) => setState(() => _filter = f),
            semanticsIdOf: (f) => switch (f) {
              _Filter.all => 'alerts_filter_all',
              _Filter.fastCashOut => 'alerts_filter_fast_cash_out',
              _Filter.passThrough => 'alerts_filter_pass_through',
            },
          ),
          const SizedBox(height: 20),
          if (_error != null && alerts == null)
            MgMessage.error(_error!, onRetry: _load, semanticsId: 'alerts_error')
          else if (shown == null)
            const MgSkeleton(rows: 5)
          else if (shown.isEmpty)
            const MgMessage(
              icon: Icons.notifications_none,
              title: 'No alerts',
              body: 'No account matches this pattern in the payments data.',
              semanticsId: 'alerts_empty',
            )
          else
            MgPanel(children: [
              for (final a in shown)
                testId('alert_row_${a['accountId']}_${a['kind']}', _AlertRow(
                  alert: a,
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: a['accountId'].toString())),
                  ),
                )),
            ]),
        ],
      ),
    );
  }
}

class _AlertRow extends StatelessWidget {
  const _AlertRow({required this.alert, required this.onTap});
  final Map<String, dynamic> alert;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final a = alert;
    final fast = a['kind'] == 'fast_cash_out';
    final last = parseTime(a['lastSeen']);
    final String title;
    final String detail;
    if (fast) {
      final median = a['medianMinutes'] == null ? null : toDouble(a['medianMinutes']);
      title = median == null ? 'Sends money on within an hour' : 'Usually sends money on within ${formatMinutes(median)}';
      detail = '${formatCount((a['quickPayments'] as num).toInt())} of ${formatCount((a['paymentsIn'] as num).toInt())} '
          'payments in were passed on within an hour, ${formatRupees(toDouble(a['amount']))} in total.';
    } else {
      final pct = passThroughPercent(toDouble(a['amount']), toDouble(a['sent']));
      title = 'Paid out $pct% of what it collected';
      detail = '${formatRupees(toDouble(a['amount']))} in from ${a['senders']} senders, '
          '${formatRupees(toDouble(a['sent']))} out.';
    }

    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 10, 14),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Icon(fast ? Icons.bolt : Icons.call_split, size: 20, color: MgColors.ink),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(a['accountId'].toString(),
                            maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(14)),
                      ),
                      if (last != null) Text(relativeTime(last), style: mgBody(12)),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(title, style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 2),
                  Text(detail, style: mgBody(13)),
                ],
              ),
            ),
            const SizedBox(width: 4),
            const Padding(
              padding: EdgeInsets.only(top: 2),
              child: Icon(Icons.chevron_right, color: MgColors.slate, size: 20),
            ),
          ],
        ),
      ),
    );
  }
}

/// One account can have several kinds of alert; the subtitle counts accounts.
int _accountCount(List<Map<String, dynamic>> alerts) => alerts.map((a) => a['accountId']).toSet().length;
