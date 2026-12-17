import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';

/// What the trained model thinks of one account and the few things about it that
/// stand out most from other accounts.
class AccountExplanationScreen extends StatefulWidget {
  const AccountExplanationScreen({super.key, required this.accountId});
  final String accountId;

  @override
  State<AccountExplanationScreen> createState() => _AccountExplanationScreenState();
}

class _AccountExplanationScreenState extends State<AccountExplanationScreen> {
  Map<String, dynamic>? _analysis;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final a = await ApiService().fetchAccountAnalysis(widget.accountId);
      if (!mounted) return;
      setState(() => _analysis = a);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) => MgPage(
        title: 'AI explanation',
        titleId: 'account_explanation_title',
        backId: 'account_explanation_back',
        subtitle: widget.accountId,
        onRefresh: _load,
        body: _buildBody(),
      );

  Widget _buildBody() {
    final a = _analysis;
    if (_error != null && a == null) {
      if (_error is ApiException && (_error as ApiException).statusCode == 404) {
        return const MgMessage(
          icon: Icons.search_off,
          title: 'No such account',
          body: 'Your organisation has no payments for this account ID.',
          semanticsId: 'account_explanation_no_account',
        );
      }
      // The API turns "the ML service is down" into a 500.
      if (_error is ApiException && (_error as ApiException).statusCode == 500) {
        return MgMessage(
          icon: Icons.cloud_off_outlined,
          title: "The scoring service isn't answering",
          body: 'It may still be starting up. Try again in a minute.',
          actionLabel: 'Try again',
          onAction: _load,
          semanticsId: 'account_explanation_error',
        );
      }
      return MgMessage.error(_error!, onRetry: _load, semanticsId: 'account_explanation_error');
    }
    if (a == null) return const MgSkeleton(rows: 3);
    return AccountExplanationView(analysis: a);
  }
}

/// Renders one /analysis response. Without scored_at the API filled in placeholder
/// figures for an account the model never scored, so none of them are shown.
class AccountExplanationView extends StatelessWidget {
  const AccountExplanationView({super.key, required this.analysis});
  final Map<String, dynamic> analysis;

  @override
  Widget build(BuildContext context) {
    final scoredAt = parseTime(analysis['scored_at']);
    if (scoredAt == null) {
      return const MgMessage(
        icon: Icons.hourglass_empty,
        title: "The model hasn't scored this account",
        body: 'It may be newer than the last scoring run, which happens every 5 minutes. '
            'Pull down to check again later.',
        semanticsId: 'account_explanation_not_scored',
      );
    }

    final level = analysis['risk_level']?.toString() ?? 'Low';
    final probability = toDouble(analysis['overall_score']).clamp(0.0, 1.0);
    final alarming = analysis['flagged'] == true || level == 'High' || level == 'Critical';
    final reasons = ((analysis['explanations'] as List?) ?? const []).whereType<Map>().toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        MgPanel(children: [
          Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                testId('account_explanation_level', Text(
                  '$level risk',
                  style: mgDisplay(22, alarming ? MgColors.seal : MgColors.ink),
                )),
                const SizedBox(height: 4),
                testId('account_explanation_probability', Text(
                  'Model probability ${(probability * 100).round()}%',
                  style: mgBody(15, MgColors.ink),
                )),
                const SizedBox(height: 12),
                _Bar(fraction: probability, color: alarming ? MgColors.seal : MgColors.ink),
              ],
            ),
          ),
        ]),
        const SizedBox(height: 28),
        const MgSectionTitle('What stands out', 'Compared with every other account in the payments data'),
        if (reasons.isEmpty)
          const MgEmptyNote('Nothing about this account stands out from most others.',
              semanticsId: 'account_explanation_reasons_empty')
        else
          MgPanel(children: [
            for (var i = 0; i < reasons.length; i++)
              testId('account_explanation_reason_$i', _Reason(reasons[i])),
          ]),
        const SizedBox(height: 28),
        MgPanel(children: [
          MgFactRow('Model', analysis['model']?.toString() ?? 'Not given', semanticsId: 'account_explanation_fact_model'),
          MgFactRow('Scored', dateTimeLabel(scoredAt), semanticsId: 'account_explanation_fact_scored_at'),
        ]),
        const SizedBox(height: 16),
        Text(
          'The suspect score on the account page blends this probability with rules about how money moves, '
          'so the two can differ.',
          style: mgBody(13),
        ),
      ],
    );
  }
}

class _Reason extends StatelessWidget {
  const _Reason(this.reason);
  final Map reason;

  @override
  Widget build(BuildContext context) {
    final weight = toDouble(reason['importance']).clamp(0.0, 1.0);
    final percentile = toDouble(reason['percentile']).round();
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(reason['feature']?.toString() ?? '', style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600)),
          const SizedBox(height: 2),
          Text('More unusual than $percentile% of accounts', style: mgBody(13)),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(child: _Bar(fraction: weight, color: MgColors.ink.withValues(alpha: 0.7))),
              const SizedBox(width: 12),
              SizedBox(
                width: 84,
                child: Text('Weight ${(weight * 100).round()}%', textAlign: TextAlign.right, style: mgBody(12)),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Thin horizontal bar filled to [fraction] on a pale track.
class _Bar extends StatelessWidget {
  const _Bar({required this.fraction, required this.color});
  final double fraction;
  final Color color;

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(1),
        child: SizedBox(
          height: 6,
          child: Stack(
            children: [
              Positioned.fill(child: ColoredBox(color: MgColors.ink.withValues(alpha: 0.08))),
              FractionallySizedBox(widthFactor: fraction, heightFactor: 1, child: ColoredBox(color: color)),
            ],
          ),
        ),
      );
}
