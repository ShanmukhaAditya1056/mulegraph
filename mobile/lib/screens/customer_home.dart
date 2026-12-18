import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/api_service.dart';
import '../services/access.dart';
import '../theme.dart';
import '../widgets/auth_ui.dart' show AuthColors, authFieldDecoration, authFieldText;
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';
import 'customer_check.dart';
import 'customer_report.dart';

/// Rupees with Indian digit grouping and two decimals: 1234567.5 -> ₹12,34,567.50. Null means "unknown".
String inr(num? v) {
  if (v == null) return '—';
  final neg = v < 0;
  final parts = v.abs().toStringAsFixed(2).split('.');
  var whole = parts[0];
  if (whole.length > 3) {
    final last3 = whole.substring(whole.length - 3);
    var rest = whole.substring(0, whole.length - 3);
    final groups = <String>[];
    while (rest.length > 2) {
      groups.insert(0, rest.substring(rest.length - 2));
      rest = rest.substring(0, rest.length - 2);
    }
    if (rest.isNotEmpty) groups.insert(0, rest);
    whole = '${groups.join(',')},$last3';
  }
  return '${neg ? '−' : ''}₹$whole.${parts[1]}';
}

/// Every customer screen says this is a demonstration and not an official channel.
class SimulatedStrip extends StatelessWidget {
  const SimulatedStrip({super.key});

  @override
  Widget build(BuildContext context) => testId('customer_simulated_banner', Container(
        width: double.infinity,
        color: MgColors.ink,
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
        child: Text('Demonstration system. Not an official complaint channel.',
            textAlign: TextAlign.center, style: mgBody(12, Colors.white.withValues(alpha: 0.72))),
      ));
}

/// Where a signed-in customer lands (staff get the analyst tabs instead). Three tabs: report a scam, my
/// reports and profile. Nothing here shows a score, a case or another person's data.
class CustomerHome extends StatefulWidget {
  const CustomerHome({super.key});

  @override
  State<CustomerHome> createState() => _CustomerHomeState();
}

class _CustomerHomeState extends State<CustomerHome> {
  int _tab = 0;
  Map<String, dynamic>? _me;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final me = await ApiService().customerMeEnsured();
      if (mounted) setState(() => _me = me);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  final _reportsKey = GlobalKey<CustomerMyReportsViewState>();

  static const _tabs = [
    (Icons.report_outlined, Icons.report, 'Report', 'customer_nav_report'),
    (Icons.list_alt_outlined, Icons.list_alt, 'My reports', 'customer_nav_reports'),
    (Icons.shield_outlined, Icons.shield, 'Check', 'customer_nav_check'),
    (Icons.person_outline, Icons.person, 'Profile', 'customer_nav_profile'),
  ];

  Future<void> _verifyPhone() async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => const CustomerPhoneScreen()));
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Scaffold(
          backgroundColor: MgColors.paper,
          body: SafeArea(child: Padding(padding: const EdgeInsets.all(20), child: MgMessage.error(_error!, onRetry: _load, semanticsId: 'customer_load'))));
    }
    final me = _me;
    if (me == null) return const Scaffold(backgroundColor: MgColors.paper, body: Center(child: CircularProgressIndicator()));
    final views = [
      CustomerReportView(phoneVerified: me['phoneVerified'] == true, onNeedPhone: _verifyPhone, onFiled: () => _reportsKey.currentState?.load()),
      CustomerMyReportsView(key: _reportsKey),
      CustomerCheckView(phoneVerified: me['phoneVerified'] == true, onNeedPhone: _verifyPhone),
      CustomerProfileView(me: me, onChanged: _load),
    ];
    return Scaffold(
      body: Column(children: [
        SafeArea(bottom: false, child: const SimulatedStrip()),
        Expanded(child: IndexedStack(index: _tab, children: views)),
      ]),
      bottomNavigationBar: NavigationBarTheme(
        data: NavigationBarThemeData(
          backgroundColor: AppTheme.surface,
          surfaceTintColor: Colors.transparent,
          indicatorColor: AppTheme.thread.withValues(alpha: 0.1),
          indicatorShape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
          height: 68,
          labelTextStyle: WidgetStateProperty.resolveWith(
            (states) => GoogleFonts.ibmPlexSans(
              fontSize: 12,
              fontWeight: states.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500,
              color: states.contains(WidgetState.selected) ? AuthColors.ink : AuthColors.slate,
            ),
          ),
          iconTheme: WidgetStateProperty.resolveWith(
            (states) => IconThemeData(
              size: 22,
              color: states.contains(WidgetState.selected) ? AppTheme.thread : AuthColors.slate,
            ),
          ),
        ),
        child: DecoratedBox(
          decoration: const BoxDecoration(border: Border(top: BorderSide(color: AuthColors.line))),
          child: NavigationBar(
            selectedIndex: _tab,
            onDestinationSelected: (i) {
              setState(() => _tab = i);
              if (i == 1) _reportsKey.currentState?.load();
            },
            destinations: [
              for (final (icon, selected, label, id) in _tabs)
                testId(id, NavigationDestination(icon: Icon(icon), selectedIcon: Icon(selected), label: label)),
            ],
          ),
        ),
      ),
    );
  }
}

class CustomerProfileView extends StatefulWidget {
  const CustomerProfileView({super.key, required this.me, required this.onChanged});
  final Map<String, dynamic> me;
  final Future<void> Function() onChanged;

  @override
  State<CustomerProfileView> createState() => _CustomerProfileViewState();
}

class _CustomerProfileViewState extends State<CustomerProfileView> {
  late final _name = TextEditingController(text: widget.me['displayName']?.toString() ?? '');
  String? _message;
  bool _busy = false;

  Future<void> _run(Future<void> Function() action, {String? done, bool signOut = false}) async {
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      await action();
      if (signOut) {
        await FirebaseAuth.instance.signOut();
        MyAccess.instance.clear();
        if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
        return;
      }
      await widget.onChanged();
      if (mounted) setState(() => _message = done);
    } catch (e) {
      if (mounted) setState(() => _message = apiErrorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _deactivate() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Deactivate your account?'),
        content: const Text('You will be signed out everywhere. Reports you already filed are kept as required.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Deactivate')),
        ],
      ),
    );
    if (ok == true) await _run(() => ApiService().customerDeactivate(), signOut: true);
  }

  @override
  Widget build(BuildContext context) {
    final me = widget.me;
    final verified = me['phoneVerified'] == true;
    return MgPage(
      title: 'Profile',
      subtitle: me['email']?.toString(),
      body: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        MgPanel(children: [
          MgFactRow('Mobile', verified ? me['phone'].toString() : 'Not verified', mono: verified, semanticsId: 'customer_profile_phone'),
        ]),
        const SizedBox(height: 12),
        if (!verified)
          MgButton(
            label: 'Verify mobile number',
            semanticsId: 'customer_profile_verify_phone',
            onPressed: () async {
              await Navigator.push(context, MaterialPageRoute(builder: (_) => const CustomerPhoneScreen()));
              await widget.onChanged();
            },
          ),
        const SizedBox(height: 20),
        const MgSectionTitle('Name'),
        testId('customer_profile_name', TextField(controller: _name, style: authFieldText, decoration: authFieldDecoration(icon: Icons.person_outline))),
        const SizedBox(height: 12),
        MgButton(label: 'Save name', secondary: true, loading: _busy, semanticsId: 'customer_profile_save', onPressed: () => _run(() => ApiService().customerRename(_name.text.trim()), done: 'Saved.')),
        const SizedBox(height: 28),
        const MgSectionTitle('Security'),
        MgButton(label: 'Sign out on all devices', secondary: true, semanticsId: 'customer_profile_sign_out_everywhere', onPressed: _busy ? null : () => _run(() => ApiService().customerRevokeSessions(), signOut: true)),
        const SizedBox(height: 12),
        MgButton(label: 'Deactivate my account', secondary: true, semanticsId: 'customer_profile_deactivate', onPressed: _busy ? null : _deactivate),
        const SizedBox(height: 12),
        MgButton(
          label: 'Sign out',
          semanticsId: 'customer_profile_sign_out',
          onPressed: _busy
              ? null
              : () async {
                  await FirebaseAuth.instance.signOut();
                  MyAccess.instance.clear();
                  if (context.mounted) Navigator.of(context).popUntil((r) => r.isFirst);
                },
        ),
        if (_message != null) ...[const SizedBox(height: 12), testId('customer_profile_message', Text(_message!, style: mgBody(14, MgColors.ink)))],
      ]),
    );
  }
}
