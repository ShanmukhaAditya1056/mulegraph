import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../services/access.dart';
import '../services/api_service.dart';
import '../services/security.dart';
import '../widgets/auth_ui.dart' show authFieldDecoration, authFieldText;
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';
import 'activity_screen.dart';
import 'cases_screen.dart';
import 'admin_screen.dart';
import 'model_analytics_screen.dart';
import 'simulator_screen.dart';
import '../widgets/test_ids.dart';
import 'user_manual.dart';

/// The signed-in investigator: who they are, their work, their activity,
/// and the app's security settings.
class ProfileSettingsScreen extends StatefulWidget {
  const ProfileSettingsScreen({super.key});

  @override
  State<ProfileSettingsScreen> createState() => _ProfileSettingsScreenState();
}

class _ProfileSettingsScreenState extends State<ProfileSettingsScreen> {
  Map<String, dynamic>? _summary;
  List<Map<String, dynamic>>? _activity;
  int _activityTotal = 0;
  Object? _error;

  static const _activityPreview = 3;
  bool _signingOut = false;

  final _security = AppSecurity.instance;

  User? get _user => FirebaseAuth.instance.currentUser;
  bool get _usesPassword => _user?.providerData.any((p) => p.providerId == 'password') ?? false;
  bool get _usesGoogle => _user?.providerData.any((p) => p.providerId == 'google.com') ?? false;

  @override
  void initState() {
    super.initState();
    _security.addListener(_onSecurityChanged);
    _load();
  }

  @override
  void dispose() {
    _security.removeListener(_onSecurityChanged);
    super.dispose();
  }

  void _onSecurityChanged() {
    if (mounted) setState(() {});
  }

  Future<void> _load() async {
    if (_user == null) return;
    try {
      final api = ApiService();
      // Only a short preview here; the full history pages in from "See all activity".
      final results = await Future.wait([api.fetchMySummary(), api.fetchActivity(limit: _activityPreview)]);
      if (!mounted) return;
      setState(() {
        _summary = results[0];
        _activity = (results[1]['entries'] as List).cast<Map<String, dynamic>>();
        _activityTotal = (results[1]['total'] as num).toInt();
        _error = null;
      });
    } catch (e) {
      // Account and security settings still work without the server.
      if (mounted) setState(() => _error = e);
    }
  }

  // ── Actions ──

  Future<void> _editName() async {
    final name = await showDialog<String>(
      context: context,
      builder: (_) => _NameDialog(initial: _user?.displayName ?? ''),
    );
    final trimmed = name?.trim();
    if (trimmed == null || trimmed.isEmpty || trimmed == _user?.displayName) return;
    try {
      await _user?.updateDisplayName(trimmed);
      await _user?.reload();
      if (!mounted) return;
      setState(() {});
      _toast('Name saved. Cases you open from now on show it.');
    } on FirebaseAuthException catch (e) {
      _toast(e.message ?? "Couldn't save your name. Try again.");
    }
  }

  Future<void> _resetPassword() async {
    final email = _user?.email;
    if (email == null) return;
    try {
      await FirebaseAuth.instance.sendPasswordResetEmail(email: email);
      _toast('We sent a password reset link to $email.');
    } on FirebaseAuthException catch (e) {
      _toast(e.message ?? "Couldn't send the reset link. Try again.");
    }
  }

  Future<void> _toggleLock(bool on) async {
    final ok = await _security.setLockEnabled(on);
    if (!ok && !on) _toast('App lock is still on. Confirm it\'s you to turn it off.');
  }

  Future<void> _chooseLockAfter() async {
    final minutes = await showDialog<int>(
      context: context,
      builder: (ctx) => SimpleDialog(
        title: Text('Lock after leaving the app', style: mgDisplay(20)),
        children: [
          for (final m in AppSecurity.lockAfterChoices)
            testId('lock_after_$m', ListTile(
              title: Text(lockAfterLabel(m), style: mgBody(15, MgColors.ink)),
              trailing: m == _security.lockAfterMinutes ? const Icon(Icons.check, color: MgColors.ink) : null,
              onTap: () => Navigator.pop(ctx, m),
            )),
        ],
      ),
    );
    if (minutes != null) await _security.setLockAfter(minutes);
  }

  Future<void> _signOut() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Sign out?', style: mgDisplay(20)),
        content: Text('You will need to sign in again to see your cases.', style: mgBody(15)),
        actions: [
          testId('profile_sign_out_cancel',
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel'))),
          testId('profile_sign_out_confirm',
              TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Sign out'))),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() => _signingOut = true);
    await _security.signOutAndShowLogin();
  }

  void _toast(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  void _push(Widget screen) => Navigator.push(context, MaterialPageRoute(builder: (_) => screen));

  // ── Layout ──

  @override
  Widget build(BuildContext context) {
    final user = _user;
    final name = user?.displayName?.trim();
    final email = user?.email;
    final shownName = (name == null || name.isEmpty) ? (email?.split('@').first ?? 'Not signed in') : name;
    return MgPage(
      title: shownName,
      titleId: 'profile_title',
      backId: 'profile_back',
      subtitle: email,
      onRefresh: _load,
      header: user == null
          ? null
          : _ProfileHeader(
              name: shownName,
              role: MyAccess.instance.profile?.roleName ?? 'No role yet',
              verified: user.emailVerified,
              google: _usesGoogle),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_error != null) ...[
            MgMessage.error(_error!, onRetry: _load, semanticsId: 'profile_error'),
            const SizedBox(height: 28),
          ],
          ..._workSection(),
          ..._activitySection(),
          ..._toolsSection(),
          ..._securitySection(),
          ..._accountSection(user),
          if (MyAccess.instance.profile?.role case final role?) ...[
            MgButton(
                label: 'User manual',
                semanticsId: 'profile_user_manual',
                icon: Icons.menu_book_outlined,
                secondary: true,
                onPressed: () => _push(UserManualScreen(role: role))),
            const SizedBox(height: 12),
          ],
          MgButton(
              label: 'Sign out',
              semanticsId: 'profile_sign_out',
              icon: Icons.logout,
              secondary: true,
              loading: _signingOut,
              onPressed: _signOut),
        ],
      ),
    );
  }

  List<Widget> _workSection() {
    final s = _summary;
    if (s == null && _error == null) {
      return const [MgSectionTitle('Your work'), MgSkeleton(rows: 3), SizedBox(height: 28)];
    }
    if (s == null) return const [];
    final byStatus = (s['casesByStatus'] as List).cast<Map<String, dynamic>>();
    final totalCases = byStatus.fold<int>(0, (sum, r) => sum + (r['n'] as num).toInt());
    final statusText = byStatus
        .map((r) => '${formatCount((r['n'] as num).toInt())} ${r['status']}'.toLowerCase())
        .join(', ');
    final accounts = (s['recentAccounts'] as List).cast<Map<String, dynamic>>();
    final shared = (s['reportsShared'] as num).toInt();
    return [
      const MgSectionTitle('Your work'),
      MgPanel(
        children: [
          // A role without case access (a bank analyst) has no cases to show or open.
          if (MyAccess.instance.canReadCases)
            _SettingRow(
              icon: Icons.folder_outlined,
              title: 'Cases you opened',
              detail: totalCases == 0 ? null : statusText,
              value: formatCount(totalCases),
              onTap: () => _push(const CasesScreen()),
              semanticsId: 'profile_cases_opened',
            ),
          _SettingRow(
              icon: Icons.ios_share,
              title: 'Reports shared',
              value: formatCount(shared),
              semanticsId: 'profile_reports_shared'),
        ],
      ),
      const SizedBox(height: 28),
      const MgSectionTitle('Accounts you looked at', 'Most recent first'),
      if (accounts.isEmpty)
        const MgEmptyNote('Accounts you open appear here.', semanticsId: 'profile_recent_accounts_empty')
      else
        MgPanel(
          children: [
            for (final a in accounts)
              testId('profile_recent_account_${a['accountId']}',
                  _RecentAccountRow(a, onTap: () => _push(AccountInvestigationScreen(accountId: a['accountId'] as String)))),
          ],
        ),
      const SizedBox(height: 28),
    ];
  }

  List<Widget> _activitySection() {
    final entries = _activity;
    if (entries == null) return const [];
    return [
      const MgSectionTitle('Recent activity', 'Recorded by the server; it can\'t be edited'),
      if (entries.isEmpty)
        const MgEmptyNote('Accounts you open, searches and cases show up here.', semanticsId: 'profile_activity_empty')
      else
        MgPanel(
          children: [
            for (final (i, e) in entries.indexed) ActivityRow(e, semanticsId: 'profile_activity_row_$i'),
            _SettingRow(
                icon: Icons.history,
                title: 'See all activity',
                value: formatCount(_activityTotal),
                onTap: () => _push(const ActivityScreen()),
                semanticsId: 'profile_see_all_activity'),
          ],
        ),
      const SizedBox(height: 28),
    ];
  }

  /// The web app's Analytics, Dataset and Admin pages, shown to the roles that may open them.
  List<Widget> _toolsSection() {
    final access = MyAccess.instance;
    return [
      const MgSectionTitle('Tools'),
      MgPanel(children: [
        _SettingRow(
            icon: Icons.query_stats,
            title: 'Model analytics',
            detail: 'How the live model did on test accounts',
            onTap: () => _push(const ModelAnalyticsScreen()),
            semanticsId: 'profile_model_analytics'),
        if (access.canSimulate)
          _SettingRow(
              icon: Icons.science_outlined,
              title: 'Simulator',
              detail: 'Demo payments and a mule ring',
              onTap: () => _push(const SimulatorScreen()),
              semanticsId: 'profile_simulator'),
        if (access.isAdmin)
          _SettingRow(
              icon: Icons.admin_panel_settings_outlined,
              title: 'Users and roles',
              detail: 'Who may use MuleGraph',
              onTap: () => _push(const AdminScreen()),
              semanticsId: 'profile_admin'),
      ]),
      const SizedBox(height: 28),
    ];
  }

  List<Widget> _securitySection() {
    final signIns = ((_summary?['signIns'] as List?) ?? const []).cast<Map<String, dynamic>>().take(3).toList();
    return [
      const MgSectionTitle('Security'),
      MgPanel(
        children: [
          _SwitchRow(
            icon: Icons.fingerprint,
            title: 'Face or fingerprint unlock',
            detail: _security.deviceSupported
                ? 'Asks when the app opens or comes back'
                : 'Set a screen lock on this phone to use it',
            value: _security.lockEnabled,
            onChanged: _security.deviceSupported ? _toggleLock : null,
            switchId: 'profile_lock_switch',
          ),
          if (_security.lockEnabled)
            _SettingRow(
              icon: Icons.timer_outlined,
              title: 'Lock after leaving',
              value: lockAfterLabel(_security.lockAfterMinutes).replaceFirst('After ', ''),
              onTap: _chooseLockAfter,
              semanticsId: 'profile_lock_after',
            ),
          _SettingRow(
            icon: Icons.screenshot_monitor_outlined,
            title: 'Screen protection',
            detail: 'Blocks screenshots, recording and previews',
            value: AppSecurity.screenProtection ? 'On' : 'Off (dev)',
            semanticsId: 'profile_screen_protection',
          ),
          if (_usesPassword)
            _SettingRow(
                icon: Icons.lock_reset,
                title: 'Reset password',
                onTap: _resetPassword,
                semanticsId: 'profile_reset_password'),
        ],
      ),
      if (signIns.isNotEmpty) ...[
        const SizedBox(height: 28),
        const MgSectionTitle('Recent sign-ins', 'Newest first'),
        MgPanel(children: [
          for (final (i, s) in signIns.indexed) testId('profile_sign_in_row_$i', _SignInRow(s)),
        ]),
      ],
      const SizedBox(height: 28),
    ];
  }

  List<Widget> _accountSection(User? user) {
    if (user == null) return const [];
    final created = user.metadata.creationTime?.toLocal();
    final lastSignIn = user.metadata.lastSignInTime?.toLocal();
    return [
      const MgSectionTitle('Account'),
      MgPanel(
        children: [
          _SettingRow(
              icon: Icons.badge_outlined,
              title: 'Name',
              value: user.displayName,
              onTap: _editName,
              semanticsId: 'profile_name'),
          MgFactRow('Role', MyAccess.instance.profile?.roleName ?? 'None yet', semanticsId: 'profile_role'),
          if (MyAccess.instance.profile?.orgName != null)
            MgFactRow('Organisation', MyAccess.instance.profile!.orgName!, semanticsId: 'profile_organisation'),
          MgFactRow('Signs in with', _usesGoogle ? 'Google' : 'Email and password', semanticsId: 'profile_signs_in_with'),
          if (created != null) MgFactRow('Member since', longDate(created), semanticsId: 'profile_member_since'),
          if (lastSignIn != null)
            MgFactRow('Last sign-in', dateTimeLabel(lastSignIn), semanticsId: 'profile_last_sign_in'),
          MgFactRow('User ID', user.uid.substring(0, 8), mono: true, semanticsId: 'profile_user_id'),
        ],
      ),
      const SizedBox(height: 28),
    ];
  }
}

/// Initials and status pills on the ink header.
class _ProfileHeader extends StatelessWidget {
  const _ProfileHeader({required this.name, required this.role, required this.verified, required this.google});
  final String name;
  final String role;
  final bool verified;
  final bool google;

  @override
  Widget build(BuildContext context) {
    final initials = name
        .split(RegExp(r'\s+'))
        .where((w) => w.isNotEmpty)
        .take(2)
        .map((w) => w[0].toUpperCase())
        .join();
    return Row(
      children: [
        Container(
          width: 48,
          height: 48,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(4),
            border: Border.all(color: Colors.white.withValues(alpha: 0.28)),
          ),
          child: Text(
            initials,
            style: GoogleFonts.schibstedGrotesk(fontSize: 18, fontWeight: FontWeight.w600, color: Colors.white),
          ),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              _HeaderPill(role, semanticsId: 'profile_pill_role'),
              _HeaderPill(verified ? 'Email verified' : 'Email not verified',
                  warn: !verified, semanticsId: 'profile_pill_verified'),
              _HeaderPill(google ? 'Google' : 'Email sign-in', semanticsId: 'profile_pill_sign_in_method'),
            ],
          ),
        ),
      ],
    );
  }
}

class _HeaderPill extends StatelessWidget {
  const _HeaderPill(this.text, {this.warn = false, this.semanticsId});
  final String text;
  final bool warn;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) => testId(semanticsId, Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(
      color: warn ? MgColors.sealOnInk.withValues(alpha: 0.2) : Colors.white.withValues(alpha: 0.1),
      borderRadius: BorderRadius.circular(3),
    ),
    child: Text(
      text,
      style: GoogleFonts.ibmPlexSans(
        fontSize: 12,
        fontWeight: FontWeight.w700,
        color: warn ? MgColors.sealOnInk : Colors.white,
      ),
    ),
  ));
}

class _RecentAccountRow extends StatelessWidget {
  const _RecentAccountRow(this.account, {required this.onTap});
  final Map<String, dynamic> account;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final score = (account['score'] as num?)?.round();
    final tier = account['tier'] as String? ?? 'low';
    final viewed = parseTime(account['lastViewed']);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 10, 12),
        child: Row(
          children: [
            if (score != null) MgScoreBadge(score: score, tier: tier, size: 38) else const SizedBox(width: 38),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(account['accountId'] as String, maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(14)),
                  const SizedBox(height: 2),
                  Text(
                    [
                      if (score != null) tierLabel(tier),
                      if (viewed != null) 'viewed ${relativeTime(viewed)}',
                    ].join(', '),
                    style: mgBody(13),
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right, color: MgColors.slate, size: 20),
          ],
        ),
      ),
    );
  }
}

class _SignInRow extends StatelessWidget {
  const _SignInRow(this.signIn);
  final Map<String, dynamic> signIn;

  @override
  Widget build(BuildContext context) {
    final at = parseTime(signIn['at']);
    final where = signIn['device'] as String? ?? (signIn['client'] == 'web' ? 'Web browser' : 'Unknown device');
    final ip = signIn['ip'] as String?;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 13, 16, 13),
      child: Row(
        children: [
          Icon(where.contains('Android') ? Icons.phone_android : Icons.laptop, size: 20, color: MgColors.slate),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(where, style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600)),
                const SizedBox(height: 2),
                Text([if (at != null) dateTimeLabel(at), ?ip].join(', '), style: mgBody(13)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SettingRow extends StatelessWidget {
  const _SettingRow({required this.icon, required this.title, this.detail, this.value, this.onTap, this.semanticsId});
  final IconData icon;
  final String title;
  final String? detail;
  final String? value;
  final VoidCallback? onTap;
  final String? semanticsId; // QA only: the row; its value text gets `<id>_value`

  @override
  Widget build(BuildContext context) => testId(semanticsId, InkWell(
    onTap: onTap,
    child: Padding(
      padding: EdgeInsets.fromLTRB(16, 14, onTap == null ? 16 : 10, 14),
      child: Row(
        children: [
          Icon(icon, size: 20, color: MgColors.slate),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600)),
                if (detail != null) ...[const SizedBox(height: 2), Text(detail!, style: mgBody(13))],
              ],
            ),
          ),
          if (value != null) ...[
            const SizedBox(width: 10),
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 130),
              child: testId(semanticsId == null ? null : '${semanticsId}_value', Text(
                value!,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.right,
                style: mgBody(14),
              )),
            ),
          ],
          if (onTap != null) const Icon(Icons.chevron_right, color: MgColors.slate, size: 20),
        ],
      ),
    ),
  ));
}

class _SwitchRow extends StatelessWidget {
  const _SwitchRow({
    required this.icon,
    required this.title,
    required this.detail,
    required this.value,
    this.onChanged,
    this.switchId,
  });
  final IconData icon;
  final String title;
  final String detail;
  final bool value;
  final ValueChanged<bool>? onChanged;
  final String? switchId; // QA only

  @override
  Widget build(BuildContext context) => InkWell(
    onTap: onChanged == null ? null : () => onChanged!(!value),
    child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 10, 10),
      child: Row(
        children: [
          Icon(icon, size: 20, color: MgColors.slate),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600)),
                const SizedBox(height: 2),
                Text(detail, style: mgBody(13)),
              ],
            ),
          ),
          testId(switchId,
              Switch(value: value, onChanged: onChanged, activeThumbColor: Colors.white, activeTrackColor: MgColors.thread)),
        ],
      ),
    ),
  );
}

/// Asks for a new name. The dialog owns its text controller and disposes it when the dialog is
/// removed: disposing it as soon as showDialog returned, while the closing animation still showed
/// the field, failed Flutter's '_dependents.isEmpty' assertion and replaced the page with an error.
class _NameDialog extends StatefulWidget {
  const _NameDialog({required this.initial});
  final String initial;

  @override
  State<_NameDialog> createState() => _NameDialogState();
}

class _NameDialogState extends State<_NameDialog> {
  late final _controller = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text('Your name', style: mgDisplay(20)),
        content: testId('profile_name_field', TextField(
          controller: _controller,
          autofocus: true,
          style: authFieldText,
          textCapitalization: TextCapitalization.words,
          decoration: authFieldDecoration(hint: 'Full name'),
          onSubmitted: (v) => Navigator.pop(context, v),
        )),
        actions: [
          testId('profile_name_cancel', TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel'))),
          testId('profile_name_save',
              TextButton(onPressed: () => Navigator.pop(context, _controller.text), child: const Text('Save'))),
        ],
      );
}
