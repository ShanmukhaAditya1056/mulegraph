import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';

/// The live model and how it did on test accounts it never saw, next to the models it was compared with.
/// The same figures as the web app's Analytics page; they come from the ML service through the API.
class ModelAnalyticsScreen extends StatefulWidget {
  const ModelAnalyticsScreen({super.key});

  @override
  State<ModelAnalyticsScreen> createState() => _ModelAnalyticsScreenState();
}

class _ModelAnalyticsScreenState extends State<ModelAnalyticsScreen> {
  Map<String, dynamic>? _metrics;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final m = await ApiService().fetchModelMetrics();
      if (mounted) setState(() => _metrics = m);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  static String _pct(Object? v) => v is num ? '${(v * 100).toStringAsFixed(1)}%' : '-';
  static String _fig(Object? v) => v is num ? (v < 10 ? v.toStringAsFixed(3) : v.toStringAsFixed(0)) : '-';

  @override
  Widget build(BuildContext context) {
    final m = _metrics;
    return MgPage(
      title: 'Model analytics',
      titleId: 'analytics_title',
      backId: 'analytics_back',
      subtitle: 'How the live model did on accounts it never saw in training',
      onRefresh: _load,
      body: m == null
          ? (_error != null
              ? MgMessage.error(_error!, onRetry: _load, semanticsId: 'analytics_error')
              : const MgSkeleton(rows: 5))
          : _content(m),
    );
  }

  Widget _content(Map<String, dynamic> m) {
    final test = (m['test_metrics'] as Map).cast<String, dynamic>();
    final trained = parseTime(m['trained_at']);
    // The "generator data only" rows are the same models on a subset of the test data.
    final compared = (m['comparison'] as List)
        .cast<Map<String, dynamic>>()
        .where((r) => !r['model'].toString().contains('generator data only'))
        .toList();
    const columns = ['Precision', 'Recall', 'F1', 'PR-AUC', 'ROC-AUC'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: MgColors.sheet, border: Border.all(color: MgColors.line), borderRadius: BorderRadius.circular(6)),
          child: Text(
            'Trained and tested on synthetic, self-labelled data. These figures show that the pipeline works, not how it would do on real bank payments.',
            style: mgBody(14, MgColors.ink),
          ),
        ),
        const SizedBox(height: 20),
        const MgSectionTitle('Live model'),
        MgPanel(children: [
          MgFactRow('Model', m['model'].toString(), semanticsId: 'analytics_model'),
          if (trained != null) MgFactRow('Trained', longDate(trained)),
          MgFactRow('Cut-off', m['cutoff'].toString()),
          MgFactRow('Precision', _pct(test['Precision']), semanticsId: 'analytics_precision'),
          MgFactRow('Recall', _pct(test['Recall']), semanticsId: 'analytics_recall'),
          MgFactRow('PR-AUC', _fig(test['PR-AUC']), semanticsId: 'analytics_pr_auc'),
          MgFactRow('Test accounts', '${formatCount((m['test_accounts'] as num).toInt())}, ${formatCount((m['test_mules'] as num).toInt())} mules'),
          MgFactRow('Trained on', '${formatCount((m['train_accounts'] as num).toInt())} accounts, ${formatCount((m['train_mules'] as num).toInt())} mules'),
        ]),
        const SizedBox(height: 28),
        const MgSectionTitle('Model comparison', 'Same test accounts for every model; a dash means not measured'),
        for (final r in compared) ...[
          MgPanel(children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
              child: Text(r['model'].toString(),
                  style: mgBody(15, MgColors.ink).copyWith(fontWeight: r['model'] == m['model'] ? FontWeight.w800 : FontWeight.w600)),
            ),
            for (final c in columns) MgFactRow(c, r[c] == null ? '-' : _fig(r[c])),
          ]),
          const SizedBox(height: 12),
        ],
      ],
    );
  }
}
