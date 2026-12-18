import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/access.dart';
import '../theme.dart';
import '../widgets/auth_ui.dart' show AuthColors;
import '../widgets/rosette.dart';
import 'access_pending_screen.dart';
import 'customer_home.dart';
import 'dashboard_screen.dart';
import 'check_upi_screen.dart';
import 'graph_screen.dart';
import 'alert_list_screen.dart';
import 'report_incident_screen.dart';
import '../services/live_alerts.dart';
import '../widgets/test_ids.dart';

/// Where every sign-in ends. Asks the server for the person's role first: without one (or when
/// disabled) they get the waiting page instead of the tabs, and a role change made by an Admin
/// while the app is open swaps between the two.
class MainScreen extends StatefulWidget {
  const MainScreen({super.key});

  @override
  State<MainScreen> createState() => _MainScreenState();
}

class _MainScreenState extends State<MainScreen> {
  final _access = MyAccess.instance;

  @override
  void initState() {
    super.initState();
    _access.clear(quiet: true); // never start from someone else's answer
    _access.addListener(_onAccessChanged);
    _access.load();
  }

  @override
  void dispose() {
    _access.removeListener(_onAccessChanged);
    super.dispose();
  }

  // Access was taken away while a screen was open on top of the tabs: close what is above this page.
  // Never this page itself, and nothing while the first answer is still loading.
  void _onAccessChanged() {
    if (!mounted || _access.state == AccessState.ready || _access.state == AccessState.loading) return;
    final here = ModalRoute.of(context);
    Navigator.of(context).popUntil((r) => r == here || r.isFirst);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: _access,
        builder: (context, _) => switch (_access.state) {
          AccessState.ready => const _Tabs(),
          AccessState.customer => const CustomerHome(),
          AccessState.loading => const _Checking(),
          final state => AccessPendingScreen(state: state, email: FirebaseAuth.instance.currentUser?.email),
        },
      );
}

class _Checking extends StatelessWidget {
  const _Checking();

  @override
  Widget build(BuildContext context) => const Scaffold(
        backgroundColor: AuthColors.ink,
        body: Center(child: Rosette(size: 72, color: AppTheme.threadOnInk, bands: 3)),
      );
}

class _Tabs extends StatefulWidget {
  const _Tabs();

  @override
  State<_Tabs> createState() => _TabsState();
}

class _TabsState extends State<_Tabs> {
  int _selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    // Signed in with a role from here on: new cases and high-risk payments become phone notifications.
    LiveAlerts.instance.start();
  }

  final List<Widget> _screens = const [
    DashboardScreen(),
    CheckUpiScreen(),
    GraphScreen(),
    AlertListScreen(),
  ];

  static const _tabs = [
    (Icons.space_dashboard_outlined, Icons.space_dashboard, 'Home', 'nav_home'),
    (Icons.document_scanner_outlined, Icons.document_scanner, 'Check UPI', 'nav_check_upi'),
    (Icons.hub_outlined, Icons.hub, 'Mule rings', 'nav_mule_rings'),
    (Icons.notifications_none, Icons.notifications, 'Alerts', 'nav_alerts'),
  ];

  @override
  Widget build(BuildContext context) {
    // Only roles that work cases (investigator, supervisor) can open one; a role change updates the button.
    return ListenableBuilder(listenable: MyAccess.instance, builder: (context, _) => _scaffold(context));
  }

  Widget _scaffold(BuildContext context) {
    final canOpenCase = MyAccess.instance.canWorkCases;
    return Scaffold(
      body: _screens[_selectedIndex],
      floatingActionButton: _selectedIndex == 0 && canOpenCase
          ? testId('fab_open_case', FloatingActionButton.extended(
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (context) => const ReportIncidentScreen()),
              ),
              backgroundColor: AppTheme.thread,
              foregroundColor: Colors.white,
              elevation: 0,
              focusElevation: 0,
              hoverElevation: 0,
              highlightElevation: 0,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
              icon: const Icon(Icons.add, size: 20),
              label: Text('Open a case', style: GoogleFonts.ibmPlexSans(fontSize: 15, fontWeight: FontWeight.w600)),
            ))
          : null,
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
            selectedIndex: _selectedIndex,
            onDestinationSelected: (i) => setState(() => _selectedIndex = i),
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
