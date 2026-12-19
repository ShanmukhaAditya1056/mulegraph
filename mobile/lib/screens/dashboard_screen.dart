import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/access.dart';
import '../services/api_service.dart';
import '../services/live_updates.dart';
import '../theme.dart';
import '../widgets/auth_ui.dart' show AuthColors, authDisplay;
import '../widgets/mg_ui.dart';
import '../widgets/rosette.dart';
import 'account_investigation_screen.dart';
import 'cases_screen.dart';
import 'graph_screen.dart';
import 'payments_screen.dart';
import 'profile_settings_screen.dart';
import '../widgets/test_ids.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardData {
  _DashboardData({
    required this.totalTransactions,
    required this.totalVolume,
    required this.totalAccounts,
    required this.riskAccounts,
    required this.weeks,
    required this.highRisk,
    required this.recent,
    required this.openCases,
    required this.casesAreMine,
    required this.showCases,
  });

  final int totalTransactions;
  final double totalVolume;
  final int totalAccounts;
  final int? riskAccounts; // null when the graph database is unavailable
  final List<Map<String, dynamic>> weeks;
  final List<Map<String, dynamic>> highRisk; // top suspect scores (account_risk)
  final List<Map<String, dynamic>> recent;
  final int openCases;
  final bool casesAreMine;
  final bool showCases;
}

class _DashboardScreenState extends State<DashboardScreen> {
  final ApiService _api = ApiService();
  _DashboardData? _data;
  bool _loading = true;
  bool _failed = false;
  StreamSubscription<void>? _caseSub;

  @override
  void initState() {
    super.initState();
    _load();
    // A case opened on the web or another phone updates the cases card right away.
    _caseSub = LiveUpdates.instance.caseChanges.listen((_) => _load(quiet: true));
  }

  @override
  void dispose() {
    _caseSub?.cancel();
    super.dispose();
  }

  /// [quiet] reloads in place, keeping the current data on screen instead of skeletons.
  Future<void> _load({bool quiet = false}) async {
    if (!quiet) {
      setState(() {
        _loading = true;
        _failed = false;
      });
    }
    final mine = FirebaseAuth.instance.currentUser != null;
    // A bank analyst has no case access (the API would answer 403): leave cases out for them.
    final showCases = MyAccess.instance.canReadCases;
    try {
      final results = await Future.wait([
        _api.fetchDashboardStats(),
        _api.fetchWeeklyVolume(),
        _api.searchAccounts(tier: 'high', limit: 5),
        _api.fetchRecentTransactions(),
        // Signed in: the investigator's own cases, the same ones the web app shows as "My cases"
        if (showCases) _api.fetchIncidentsPage(mine: mine) else Future.value(<String, dynamic>{}),
      ]);
      final kpis = (results[0] as Map<String, dynamic>)['kpis'] as Map<String, dynamic>? ?? {};
      final cases = ((results[4] as Map<String, dynamic>)['cases'] as List<dynamic>? ?? []);
      if (!mounted) return;
      setState(() {
        _data = _DashboardData(
          totalTransactions: (kpis['totalTransactions'] as num?)?.toInt() ?? 0,
          totalVolume: (kpis['totalVolume'] as num?)?.toDouble() ?? 0,
          totalAccounts: (kpis['totalAccounts'] as num?)?.toInt() ?? 0,
          riskAccounts: (kpis['riskAccounts'] as num?)?.toInt(),
          weeks: (results[1] as List).cast<Map<String, dynamic>>(),
          highRisk: ((results[2] as Map<String, dynamic>)['accounts'] as List).cast<Map<String, dynamic>>(),
          recent: (results[3] as List).cast<Map<String, dynamic>>(),
          openCases: cases.where((c) => (c['status'] ?? '').toString().toLowerCase() != 'closed').length,
          casesAreMine: mine,
          showCases: showCases,
        );
        _loading = false;
      });
    } catch (_) {
      // A failed background refresh keeps what is already on screen.
      if (!mounted || (quiet && _data != null)) return;
      setState(() {
        _loading = false;
        _failed = true;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: AuthColors.ink,
        body: RefreshIndicator(
          onRefresh: _load,
          color: AuthColors.ink,
          child: CustomScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: [
              SliverToBoxAdapter(child: _Header(data: _data, loading: _loading)),
              SliverFillRemaining(
                hasScrollBody: false,
                child: Container(
                  color: AuthColors.paper,
                  padding: const EdgeInsets.fromLTRB(20, 28, 20, 112), // room for the FAB
                  child: _buildSheet(),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildSheet() {
    if (_failed) return _ErrorState(onRetry: _load);
    final data = _data;
    if (_loading && data == null) return const MgSkeleton();
    if (data == null) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Expanded(child: MgSectionTitle('High-risk accounts', 'Highest suspect scores first')),
            testId('dashboard_high_risk_see_all', TextButton(
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const GraphScreen())),
              style: TextButton.styleFrom(foregroundColor: MgColors.thread, visualDensity: VisualDensity.compact),
              child: const Text('See all'),
            )),
          ],
        ),
        if (data.highRisk.isEmpty)
          const MgEmptyNote('No high-risk accounts right now.', semanticsId: 'dashboard_high_risk_empty')
        else
          MgPanel(
            children: [
              for (final a in data.highRisk)
                testId('dashboard_risk_row_${a['accountId']}', _RiskRow(
                  account: a,
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (context) => AccountInvestigationScreen(accountId: a['accountId'].toString()),
                    ),
                  ),
                )),
            ],
          ),
        const SizedBox(height: 28),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Expanded(child: MgSectionTitle('Recent payments')),
            testId('dashboard_payments_see_all', TextButton(
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PaymentsScreen())),
              style: TextButton.styleFrom(foregroundColor: MgColors.thread, visualDensity: VisualDensity.compact),
              child: const Text('See all'),
            )),
          ],
        ),
        if (data.recent.isEmpty)
          const MgEmptyNote('No payments recorded yet.', semanticsId: 'dashboard_payments_empty')
        else
          MgPanel(children: [
            for (final t in data.recent) MgPaymentRow(tx: t, semanticsId: 'dashboard_payment_row_${t['transaction_id']}'),
          ]),
        if (data.showCases) ...[
          const SizedBox(height: 28),
          testId('dashboard_cases_card', _CasesRow(
            openCases: data.openCases,
            mine: data.casesAreMine,
            onTap: () => Navigator.push(context, MaterialPageRoute(builder: (context) => const CasesScreen())),
          )),
        ],
      ],
    );
  }
}

// ───────────────────────────── Header ─────────────────────────────

class _Header extends StatelessWidget {
  const _Header({required this.data, required this.loading});
  final _DashboardData? data;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final user = FirebaseAuth.instance.currentUser;
    final muted = Colors.white.withValues(alpha: 0.68);
    final d = data;
    final profile = MyAccess.instance.profile;
    // Who is looking, and at whose data: the role and organisation the API gave this person.
    final scope = [?profile?.roleName, ?profile?.orgName].join(', ');

    return Padding(
      padding: EdgeInsets.fromLTRB(20, MediaQuery.paddingOf(context).top + 12, 20, 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Rosette(size: 24, color: AppTheme.threadOnInk),
              const SizedBox(width: 10),
              Expanded(child: Text('MuleGraph', style: authDisplay(18, Colors.white))),
              _Avatar(
                user: user,
                onTap: () =>
                    Navigator.push(context, MaterialPageRoute(builder: (context) => const ProfileSettingsScreen())),
              ),
            ],
          ),
          const SizedBox(height: 28),
          if (scope.isNotEmpty)
            testId('dashboard_scope', Text(scope, style: GoogleFonts.ibmPlexSans(fontSize: 13, color: muted))),
          const SizedBox(height: 6),
          if (d == null)
            _HeroSkeleton(animate: loading)
          else ...[
            testId('dashboard_hero_amount', Text(
              '${formatRupees(d.totalVolume)} moved across ${formatCount(d.totalTransactions)} payments',
              style: authDisplay(26, Colors.white).copyWith(height: 1.18),
            )),
            const SizedBox(height: 8),
            testId('dashboard_hero_count', Text(
              d.riskAccounts == null
                  ? '${formatCount(d.totalAccounts)} accounts in the network'
                  : '${formatCount(d.totalAccounts)} accounts in the network, ${formatCount(d.riskAccounts!)} high-risk',
              style: GoogleFonts.ibmPlexSans(fontSize: 14, color: muted, height: 1.4),
            )),
            if (d.weeks.isNotEmpty) ...[
              const SizedBox(height: 24),
              _WeeklyBars(weeks: d.weeks),
            ],
          ],
        ],
      ),
    );
  }
}

class _Avatar extends StatelessWidget {
  const _Avatar({required this.user, required this.onTap});
  final User? user;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final source = (user?.displayName?.trim().isNotEmpty ?? false) ? user!.displayName! : (user?.email ?? '');
    final initials = source
        .split(RegExp(r'[\s@._]+'))
        .where((p) => p.isNotEmpty)
        .take(2)
        .map((p) => p[0].toUpperCase())
        .join();
    return Semantics(
      identifier: 'dashboard_profile', // QA only
      button: true,
      label: 'Profile and settings',
      child: InkResponse(
        onTap: onTap,
        radius: 24,
        child: Container(
          width: 40,
          height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(4),
            border: Border.all(color: Colors.white.withValues(alpha: 0.28)),
          ),
          child: initials.isEmpty
              ? const Icon(Icons.person_outline, color: Colors.white, size: 20)
              : Text(initials,
                  style: GoogleFonts.schibstedGrotesk(fontSize: 14, fontWeight: FontWeight.w600, color: Colors.white)),
        ),
      ),
    );
  }
}

/// Weekly payment volume. The latest week is highlighted.
class _WeeklyBars extends StatelessWidget {
  const _WeeklyBars({required this.weeks});
  final List<Map<String, dynamic>> weeks;

  @override
  Widget build(BuildContext context) {
    final amounts = weeks.map((w) => (w['amount'] as num).toDouble()).toList();
    final first = DateTime.parse(weeks.first['week'] as String);
    final last = DateTime.parse(weeks.last['week'] as String);
    final label = GoogleFonts.ibmPlexSans(fontSize: 12, color: Colors.white.withValues(alpha: 0.55));
    return Semantics(
      label: 'Weekly payment volume from ${shortDate(first)} to ${shortDate(last)}. '
          'Latest week ${formatRupees(amounts.last)}.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text('Weekly payments', style: label)),
              Text('This week ${formatRupees(amounts.last)}',
                  style: GoogleFonts.ibmPlexSans(
                      fontSize: 12, fontWeight: FontWeight.w600, color: AppTheme.threadOnInk)),
            ],
          ),
          const SizedBox(height: 10),
          SizedBox(height: 72, child: CustomPaint(painter: _BarsPainter(amounts))),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [Text(shortDate(first), style: label), Text(shortDate(last), style: label)],
          ),
        ],
      ),
    );
  }
}

class _BarsPainter extends CustomPainter {
  _BarsPainter(this.values);
  final List<double> values;

  @override
  void paint(Canvas canvas, Size size) {
    if (values.isEmpty) return;
    final maxV = values.reduce(math.max);
    final gap = 4.0;
    final w = (size.width - gap * (values.length - 1)) / values.length;
    for (var i = 0; i < values.length; i++) {
      final isLast = i == values.length - 1;
      final h = maxV == 0 ? 0.0 : (values[i] / maxV) * size.height;
      final x = i * (w + gap);
      // Track so empty weeks still read as weeks
      canvas.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTWH(x, size.height - 2, w, 2), const Radius.circular(1)),
        Paint()..color = Colors.white.withValues(alpha: 0.08),
      );
      if (h <= 0) continue;
      canvas.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTWH(x, size.height - math.max(h, 3), w, math.max(h, 3)),
            const Radius.circular(1.5)),
        Paint()..color = isLast ? AppTheme.threadOnInk : Colors.white.withValues(alpha: 0.28),
      );
    }
  }

  @override
  bool shouldRepaint(_BarsPainter old) => old.values != values;
}

// ───────────────────────────── Sheet pieces ─────────────────────────────

class _RiskRow extends StatelessWidget {
  const _RiskRow({required this.account, required this.onTap});
  final Map<String, dynamic> account;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final reasons = ((account['reasons'] as List?) ?? const []).map((r) => r.toString()).toList();
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
        child: Row(
          children: [
            MgScoreBadge(score: (account['score'] as num).toInt(), tier: account['tier'].toString()),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(account['accountId'].toString(), maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(15)),
                  const SizedBox(height: 3),
                  Text(
                    reasons.isEmpty ? 'Nothing unusual found' : reasons.first,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: mgBody(13),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 4),
            const Icon(Icons.chevron_right, color: MgColors.slate, size: 20),
          ],
        ),
      ),
    );
  }
}

class _CasesRow extends StatelessWidget {
  const _CasesRow({required this.openCases, required this.mine, required this.onTap});
  final int openCases;
  final bool mine; // count is the signed-in investigator's own cases
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AuthColors.ink,
      borderRadius: BorderRadius.circular(6),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(6),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 16, 14, 16),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    testId('dashboard_cases_count', Text(
                      openCases == 0
                          ? (mine ? 'You have no open cases' : 'No open cases')
                          : '${mine ? 'You have ' : ''}$openCases open case${openCases == 1 ? '' : 's'}',
                      style: GoogleFonts.schibstedGrotesk(fontSize: 17, fontWeight: FontWeight.w600, color: Colors.white),
                    )),
                    const SizedBox(height: 2),
                    Text('View and update your investigations',
                        style: GoogleFonts.ibmPlexSans(fontSize: 13, color: Colors.white.withValues(alpha: 0.65))),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right, color: Colors.white),
            ],
          ),
        ),
      ),
    );
  }
}

class _ErrorState extends StatelessWidget {
  const _ErrorState({required this.onRetry});
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.cloud_off_outlined, size: 32, color: AuthColors.slate),
          const SizedBox(height: 14),
          testId('dashboard_error_title', Text("Can't reach the MuleGraph server",
              style: GoogleFonts.schibstedGrotesk(fontSize: 19, fontWeight: FontWeight.w600, color: AuthColors.ink))),
          const SizedBox(height: 6),
          Text('Check that the API is running and your phone can reach it, then try again.',
              style: GoogleFonts.ibmPlexSans(fontSize: 14, color: AuthColors.slate, height: 1.4)),
          const SizedBox(height: 18),
          testId('dashboard_retry', FilledButton(
            onPressed: onRetry,
            style: FilledButton.styleFrom(
              backgroundColor: AppTheme.thread,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
              padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
            ),
            child: Text('Try again', style: GoogleFonts.schibstedGrotesk(fontSize: 15, fontWeight: FontWeight.w600)),
          )),
        ],
      ),
    );
  }
}

// ───────────────────────────── Skeletons ─────────────────────────────

class _HeroSkeleton extends StatelessWidget {
  const _HeroSkeleton({required this.animate});
  final bool animate;

  @override
  Widget build(BuildContext context) {
    Widget bar(double w, double h) => Container(
          width: w,
          height: h,
          margin: const EdgeInsets.only(bottom: 10),
          decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(4)),
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [bar(280, 28), bar(200, 28), const SizedBox(height: 6), bar(220, 14), const SizedBox(height: 24), bar(double.infinity, 72)],
    );
  }
}
