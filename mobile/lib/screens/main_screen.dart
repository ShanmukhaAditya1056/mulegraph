import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../widgets/auth_ui.dart' show AuthColors;
import 'dashboard_screen.dart';
import 'check_upi_screen.dart';
import 'graph_screen.dart';
import 'alert_list_screen.dart';
import 'report_incident_screen.dart';
import '../services/live_alerts.dart';
import '../widgets/test_ids.dart';

class MainScreen extends StatefulWidget {
  const MainScreen({super.key});

  @override
  State<MainScreen> createState() => _MainScreenState();
}

class _MainScreenState extends State<MainScreen> {
  int _selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    // Signed in from here on: new cases and high-risk payments become phone notifications.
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
    return Scaffold(
      body: _screens[_selectedIndex],
      floatingActionButton: _selectedIndex == 0
          ? testId('fab_open_case', FloatingActionButton.extended(
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (context) => const ReportIncidentScreen()),
              ),
              backgroundColor: AuthColors.ink,
              foregroundColor: Colors.white,
              elevation: 3,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
              icon: const Icon(Icons.add, size: 22, color: AuthColors.signal),
              label: Text('Open a case', style: GoogleFonts.spaceGrotesk(fontSize: 15, fontWeight: FontWeight.w600)),
            ))
          : null,
      bottomNavigationBar: NavigationBarTheme(
        data: NavigationBarThemeData(
          backgroundColor: Colors.white,
          surfaceTintColor: Colors.transparent,
          indicatorColor: AuthColors.ink,
          height: 68,
          labelTextStyle: WidgetStateProperty.resolveWith(
            (states) => GoogleFonts.hankenGrotesk(
              fontSize: 12,
              fontWeight: states.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500,
              color: states.contains(WidgetState.selected) ? AuthColors.ink : AuthColors.slate,
            ),
          ),
          iconTheme: WidgetStateProperty.resolveWith(
            (states) => IconThemeData(
              size: 22,
              color: states.contains(WidgetState.selected) ? Colors.white : AuthColors.slate,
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
