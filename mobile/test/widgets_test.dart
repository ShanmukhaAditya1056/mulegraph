// Widgets: score badges, activity entries and fact rows render correctly and
// never overflow on a narrow phone.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:mobile/screens/activity_screen.dart';
import 'package:mobile/widgets/mg_ui.dart';

Widget _app(Widget child, {double width = 320}) => MaterialApp(
      home: Scaffold(
        body: Center(child: SizedBox(width: width, child: child)),
      ),
    );

void main() {
  setUpAll(() => GoogleFonts.config.allowRuntimeFetching = false);

  group('MgScoreBadge', () {
    testWidgets('shows the score', (tester) async {
      await tester.pumpWidget(_app(const MgScoreBadge(score: 90, tier: 'high')));
      expect(find.text('90'), findsOneWidget);
    });

    testWidgets('only High risk gets the amber border', (tester) async {
      BoxDecoration decorationOf(String tier) {
        final box = tester.widget<Container>(find.descendant(of: find.byType(MgScoreBadge), matching: find.byType(Container)));
        return box.decoration! as BoxDecoration;
      }

      await tester.pumpWidget(_app(const MgScoreBadge(score: 90, tier: 'high')));
      expect(decorationOf('high').border, isNotNull);
      await tester.pumpWidget(_app(const MgScoreBadge(score: 50, tier: 'medium')));
      expect(decorationOf('medium').border, isNull);
      await tester.pumpWidget(_app(const MgScoreBadge(score: 10, tier: 'low')));
      expect(decorationOf('low').border, isNull);
    });
  });

  group('ActivityRow', () {
    final cases = {
      'view_account': 'Viewed account 4d169b17',
      'search': 'Searched accounts for "4d169b17"',
      'check_upi': 'Checked UPI ID 4d169b17',
      'search_payments': 'Searched payments for "4d169b17"',
      'open_case': 'Opened case 4d169b17',
      'view_case': 'Viewed case 4d169b17',
      'share_report': 'Shared the report on 4d169b17',
      'sign_in': 'Signed in',
    };
    cases.forEach((action, text) {
      testWidgets('describes $action', (tester) async {
        await tester.pumpWidget(_app(ActivityRow({'action': action, 'target': '4d169b17', 'client': 'android'})));
        expect(find.text(text), findsOneWidget);
      });
    });

    testWidgets('shows when and where', (tester) async {
      final at = DateTime.now().subtract(const Duration(minutes: 5)).toUtc().toIso8601String();
      await tester.pumpWidget(_app(ActivityRow({'action': 'sign_in', 'client': 'web', 'at': at})));
      expect(find.text('5 min ago, Web'), findsOneWidget);
    });

    testWidgets('a very long search fits on a narrow phone', (tester) async {
      await tester.pumpWidget(_app(ActivityRow({'action': 'search', 'target': 'x' * 300, 'client': 'android'}), width: 280));
      expect(tester.takeException(), isNull);
    });
  });

  group('MgFactRow', () {
    testWidgets('a long value wraps instead of overflowing', (tester) async {
      await tester.pumpWidget(_app(MgFactRow('Server', 'http://10.228.141.252:5000/api/${'segment/' * 20}', mono: true), width: 280));
      expect(tester.takeException(), isNull);
    });
  });

  group('MgPanel', () {
    testWidgets('puts dividers only between rows', (tester) async {
      await tester.pumpWidget(_app(const MgPanel(children: [Text('a'), Text('b'), Text('c')])));
      expect(find.byType(Divider), findsNWidgets(2));
    });
  });
}
