import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/api_service.dart';
import '../services/security.dart';
import '../theme.dart';
import '../widgets/auth_ui.dart' show AuthColors, authFieldDecoration, authFieldText;
import '../widgets/customer_ui.dart';
import '../widgets/mg_ui.dart';
import '../widgets/test_ids.dart';
import 'customer_check.dart';
import 'customer_more.dart';
import 'customer_report.dart';
import 'user_manual.dart';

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
  int _unread = 0;

  @override
  void initState() {
    super.initState();
    _load();
    _countUnread();
  }

  Future<void> _countUnread() async {
    try {
      final rows = await ApiService().customerNotifications();
      if (mounted) setState(() => _unread = rows.where((n) => n['read'] != true).length);
    } catch (_) {
      // The bell still opens the list, which reports its own errors.
    }
  }

  Future<void> _openNotifications() async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => const CustomerNotificationsScreen()));
    await _countUnread();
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
        Container(
          color: MgColors.ink,
          child: SafeArea(
            bottom: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 6, 8, 2),
              child: Row(children: [
                Expanded(child: Text('MuleGraph', style: mgDisplay(16, Colors.white))),
                testId('customer_notifications_open', IconButton(
                  tooltip: 'Notifications',
                  onPressed: _openNotifications,
                  icon: Badge(
                    isLabelVisible: _unread > 0,
                    label: Text('$_unread'),
                    child: const Icon(Icons.notifications_outlined, color: Colors.white),
                  ),
                )),
              ]),
            ),
          ),
        ),
        // The bar above has taken the status-bar space, so the pages must not add it again.
        Expanded(child: MediaQuery.removePadding(context: context, removeTop: true, child: IndexedStack(index: _tab, children: views))),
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
              _countUnread();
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
        await AppSecurity.instance.signOutAndShowLogin();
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
      measureBody: false,
      header: Row(children: [
        CircleAvatar(
          radius: 28,
          backgroundColor: Colors.white.withValues(alpha: 0.12),
          child: Text((me['displayName']?.toString() ?? '').trim().isEmpty ? 'C' : me['displayName'].toString().trim()[0].toUpperCase(), style: mgDisplay(24, Colors.white)),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(me['displayName']?.toString() ?? 'Customer', style: mgDisplay(20, Colors.white)),
            Text(me['email']?.toString() ?? '', style: mgBody(13, Colors.white.withValues(alpha: 0.68))),
          ]),
        ),
      ]),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        CustomerSection(title: 'Your details', children: [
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
        const SizedBox(height: 16),
        Text('Name', style: mgBody(13)),
        const SizedBox(height: 6),
        testId('customer_profile_name', TextField(controller: _name, style: authFieldText, decoration: authFieldDecoration(icon: Icons.person_outline))),
        const SizedBox(height: 12),
        MgButton(label: 'Save name', secondary: true, loading: _busy, semanticsId: 'customer_profile_save', onPressed: () => _run(() => ApiService().customerRename(_name.text.trim()), done: 'Saved.')),
        ]),
        CustomerSection(title: 'Privacy', children: [
        CustomerPrivacySection(emailUpdates: me['emailUpdates'] == true, onChanged: widget.onChanged),
        ]),
        CustomerSection(title: 'Help', children: [
        CustomerAction(icon: Icons.menu_book_outlined, label: 'User manual', semanticsId: 'customer_profile_user_manual', onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const UserManualScreen(role: 'customer')))),
        ]),
        CustomerSection(title: 'Security', children: [
        CustomerAction(icon: Icons.devices_outlined, label: 'Sign out on all devices', semanticsId: 'customer_profile_sign_out_everywhere', onTap: _busy ? null : () => _run(() => ApiService().customerRevokeSessions(), signOut: true)),
        CustomerAction(icon: Icons.person_off_outlined, label: 'Deactivate my account', color: MgColors.seal, semanticsId: 'customer_profile_deactivate', onTap: _busy ? null : _deactivate),
        ]),
        MgButton(
          label: 'Sign out',
          semanticsId: 'customer_profile_sign_out',
          onPressed: _busy ? null : () => AppSecurity.instance.signOutAndShowLogin(),
        ),
        if (_message != null) ...[const SizedBox(height: 12), testId('customer_profile_message', Text(_message!, style: mgBody(14, MgColors.ink)))],
      ]),
    );
  }
}
