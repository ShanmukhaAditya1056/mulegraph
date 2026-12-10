// QA automation ids: stable identifiers (Android resource-ids) land on the right
// semantics nodes. Names must match automation/testids/android.json.
import 'package:flutter/material.dart';
import 'dart:ui' show Tristate;
import 'package:flutter/semantics.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:mobile/screens/check_upi_screen.dart';
import 'package:mobile/screens/login_screen.dart';
import 'package:mobile/screens/report_incident_screen.dart';
import 'package:mobile/widgets/mg_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

Widget _app(Widget child) => MaterialApp(home: Scaffold(body: SingleChildScrollView(child: child)));

/// The id is on an editable text field node, so Appium can type into it.
void _expectTextField(WidgetTester tester, String id) {
  final node = tester.getSemantics(find.bySemanticsIdentifier(id));
  expect(node.flagsCollection.isTextField, isTrue, reason: '$id should be the editable node');
}

void main() {
  setUpAll(() => GoogleFonts.config.allowRuntimeFetching = false);

  testWidgets('MgMessage exposes title, body and action ids', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(_app(MgMessage(
      icon: Icons.folder_open_outlined,
      title: 'No cases yet',
      body: 'Open a case.',
      actionLabel: 'Open a case',
      onAction: () {},
      semanticsId: 'cases_empty',
    )));
    expect(find.bySemanticsIdentifier('cases_empty_title'), findsOneWidget);
    expect(find.bySemanticsIdentifier('cases_empty_body'), findsOneWidget);
    expect(find.bySemanticsIdentifier('cases_empty_action'), findsOneWidget);
    expect(tester.getSemantics(find.bySemanticsIdentifier('cases_empty_title')).label, 'No cases yet');
    handle.dispose();
  });

  testWidgets('without an id nothing is added', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(_app(const MgMessage(icon: Icons.history, title: 'Nothing yet', body: 'x')));
    expect(find.bySemanticsIdentifier(RegExp('.')), findsNothing);
    handle.dispose();
  });

  testWidgets('fact row value and payment row ids', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(_app(Column(children: [
      const MgFactRow('Status', 'Open', semanticsId: 'case_details_status'),
      MgPaymentRow(
        tx: const {'sender_id': 'A1', 'receiver_id': 'B2', 'amount': 500, 'transaction_id': 'TXN1'},
        onTap: () {},
        semanticsId: 'payment_row_TXN1',
      ),
    ])));
    expect(tester.getSemantics(find.bySemanticsIdentifier('case_details_status')).label, 'Open');
    final row = tester.getSemantics(find.bySemanticsIdentifier('payment_row_TXN1'));
    expect(row.getSemanticsData().hasAction(SemanticsAction.tap), isTrue);
    handle.dispose();
  });

  testWidgets('login fields, buttons and links', (tester) async {
    // A phone-sized screen: the sign-in page is laid out to fit one without scrolling.
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.0; // test fonts are wider than the real ones
    addTearDown(tester.view.reset);
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(const MaterialApp(home: LoginScreen()));
    await tester.pump();
    _expectTextField(tester, 'login_email');
    _expectTextField(tester, 'login_password');
    for (final id in ['login_password_toggle', 'login_forgot_password', 'login_sign_in', 'login_google', 'login_create_account']) {
      expect(find.bySemanticsIdentifier(id), findsOneWidget, reason: id);
    }
    handle.dispose();
  });

  testWidgets('check UPI query field and button', (tester) async {
    SharedPreferences.setMockInitialValues({'recent_checks': ['name@okaxis']});
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(const MaterialApp(home: CheckUpiScreen()));
    await tester.pump();
    _expectTextField(tester, 'check_upi_query');
    expect(find.bySemanticsIdentifier('check_upi_check'), findsOneWidget);
    expect(find.bySemanticsIdentifier('check_upi_clear'), findsOneWidget);
    expect(find.bySemanticsIdentifier('check_upi_recent_0'), findsOneWidget);
    handle.dispose();
  });

  testWidgets('open-a-case form ids, including type chips', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(const MaterialApp(home: ReportIncidentScreen(suspectAccountId: '4d169b17')));
    await tester.pump();
    _expectTextField(tester, 'report_suspect');
    _expectTextField(tester, 'report_amount');
    _expectTextField(tester, 'report_details');
    for (final slug in ['money_mule', 'upi_fraud', 'phishing', 'identity_theft', 'other']) {
      expect(find.bySemanticsIdentifier('report_type_$slug'), findsOneWidget, reason: slug);
    }
    final chip = tester.getSemantics(find.bySemanticsIdentifier('report_type_money_mule'));
    expect(chip.flagsCollection.isSelected, Tristate.isTrue);
    expect(find.bySemanticsIdentifier('report_open_case'), findsOneWidget);
    expect(find.bySemanticsIdentifier('report_title'), findsOneWidget);
    handle.dispose();
  });
}
