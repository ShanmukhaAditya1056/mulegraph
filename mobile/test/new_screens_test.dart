// AI explanation, evidence check and investigation report: what each screen
// shows for the server's answers, and that none of them invents a figure.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:mobile/screens/account_explanation_screen.dart';
import 'package:mobile/screens/account_investigation_screen.dart';
import 'package:mobile/screens/account_report_screen.dart';
import 'package:mobile/screens/evidence_check_screen.dart';
import 'package:mobile/widgets/mg_ui.dart';

Widget _app(Widget child) => MaterialApp(home: Scaffold(body: SingleChildScrollView(child: child)));

/// A narrow phone: 320 x 800 logical pixels.
void _narrowPhone(WidgetTester tester) {
  tester.view.physicalSize = const Size(960, 2400);
  tester.view.devicePixelRatio = 3.0;
  addTearDown(tester.view.reset);
}

const _scored = {
  'id': 'MULE01',
  'overall_score': 0.8731,
  'risk_level': 'High',
  'flagged': true,
  'explanations': [
    {'feature': 'Paid by 10 different accounts', 'importance': 0.412, 'percentile': 99},
    {'feature': 'Money usually leaves after 4 minutes', 'importance': 0.236, 'percentile': 91},
  ],
  'model': 'Random Forest',
  'scored_at': '2026-12-12T09:30:00',
};

AccountData _account({Map<String, dynamic>? risk}) => AccountData.from(
      'MULE01',
      {
        'upi_id': 'mule01@ybl',
        'stats': {'total_inflow': 100000, 'total_outflow': 98000, 'total_tx': 11, 'unique_senders': 2, 'unique_receivers': 1},
        'first_seen': '2026-12-01T10:00:00Z',
        'last_seen': '2026-12-01T11:00:00Z',
        'risk': ?risk,
      },
      [
        // Neo4j edge: amount as display text.
        {'source': {'id': 'V1'}, 'target': {'id': 'MULE01'}, 'amount': '₹1,234'},
        // PostgreSQL edge for the same payer: total and payment count.
        {'source': {'id': 'V1'}, 'target': {'id': 'MULE01'}, 'total': 766, 'payments': 2},
        {'source': {'id': 'V2'}, 'target': {'id': 'MULE01'}, 'total': 500, 'payments': 1},
        {'source': {'id': 'MULE01'}, 'target': {'id': 'CASH01'}, 'total': 98000, 'payments': 1},
      ],
      const [],
    );

void main() {
  setUpAll(() => GoogleFonts.config.allowRuntimeFetching = false);

  group('AccountExplanationView', () {
    testWidgets('shows the level, probability and each reason', (tester) async {
      final handle = tester.ensureSemantics();
      await tester.pumpWidget(_app(const AccountExplanationView(analysis: _scored)));
      expect(find.text('High risk'), findsOneWidget);
      expect(find.text('Model probability 87%'), findsOneWidget);
      expect(find.text('Paid by 10 different accounts'), findsOneWidget);
      expect(find.text('More unusual than 99% of accounts'), findsOneWidget);
      expect(find.text('Weight 41%'), findsOneWidget);
      for (final id in [
        'account_explanation_level',
        'account_explanation_probability',
        'account_explanation_reason_0',
        'account_explanation_reason_1',
        'account_explanation_fact_model',
        'account_explanation_fact_scored_at',
      ]) {
        expect(find.bySemanticsIdentifier(id), findsOneWidget, reason: id);
      }
      handle.dispose();
    });

    testWidgets('an unscored account shows no placeholder figures', (tester) async {
      final handle = tester.ensureSemantics();
      // What the API sends when the model has never scored the account.
      await tester.pumpWidget(_app(const AccountExplanationView(
          analysis: {'id': 'NEW01', 'risk_level': 'Low', 'overall_score': 0.1, 'explanations': []})));
      expect(find.text("The model hasn't scored this account"), findsOneWidget);
      expect(find.bySemanticsIdentifier('account_explanation_not_scored_title'), findsOneWidget);
      expect(find.textContaining('10%'), findsNothing);
      expect(find.text('Low risk'), findsNothing);
      handle.dispose();
    });

    testWidgets('amber only for High, Critical or flagged', (tester) async {
      Color? levelColor(String level) => tester.widget<Text>(find.text('$level risk')).style?.color;
      Map<String, dynamic> withLevel(String level, {bool flagged = false}) =>
          {..._scored, 'risk_level': level, 'flagged': flagged};

      await tester.pumpWidget(_app(AccountExplanationView(analysis: withLevel('Critical', flagged: true))));
      expect(levelColor('Critical'), MgColors.signalText);
      await tester.pumpWidget(_app(AccountExplanationView(analysis: withLevel('Medium'))));
      expect(levelColor('Medium'), MgColors.ink);
      await tester.pumpWidget(_app(AccountExplanationView(analysis: withLevel('Low'))));
      expect(levelColor('Low'), MgColors.ink);
    });

    testWidgets('no reasons gives a note', (tester) async {
      final handle = tester.ensureSemantics();
      await tester.pumpWidget(_app(AccountExplanationView(analysis: {..._scored, 'explanations': []})));
      expect(find.bySemanticsIdentifier('account_explanation_reasons_empty'), findsOneWidget);
      handle.dispose();
    });
  });

  group('sha256Hex', () {
    test('matches the standard test vectors', () async {
      expect(await sha256Hex(Stream.value(utf8.encode('abc'))),
          'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
      expect(await sha256Hex(const Stream.empty()),
          'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    });

    test('gives the same answer however the bytes are split', () async {
      final whole = List<int>.generate(200000, (i) => i % 251);
      final chunks = [for (var i = 0; i < whole.length; i += 65536) whole.sublist(i, (i + 65536).clamp(0, whole.length))];
      expect(await sha256Hex(Stream.fromIterable(chunks)), await sha256Hex(Stream.value(whole)));
    });
  });

  group('EvidenceCheckScreen', () {
    testWidgets('starts with no file chosen', (tester) async {
      final handle = tester.ensureSemantics();
      await tester.pumpWidget(const MaterialApp(home: EvidenceCheckScreen(caseId: 'CASE-QA-001', incidentId: 1)));
      expect(find.bySemanticsIdentifier('evidence_check_title'), findsOneWidget);
      expect(find.bySemanticsIdentifier('evidence_check_pick'), findsOneWidget);
      expect(tester.getSemantics(find.bySemanticsIdentifier('evidence_check_status')).label, 'No file chosen');
      expect(find.bySemanticsIdentifier('evidence_check_file_name'), findsNothing);
      handle.dispose();
    });
  });

  group('EvidenceVerdict', () {
    Map<String, dynamic> match(int incidentId) => {
          'sha256': 'a' * 64,
          'match': true,
          'evidence': {'id': 42, 'incident_id': incidentId, 'file_type': 'image/png', 'uploaded_at': '2026-12-12T09:00:00Z'},
        };

    testWidgets('a match on this case', (tester) async {
      final handle = tester.ensureSemantics();
      await tester.pumpWidget(_app(EvidenceVerdict(result: match(1), incidentId: 1)));
      expect(find.text('Matches registered evidence'), findsOneWidget);
      expect(tester.getSemantics(find.bySemanticsIdentifier('evidence_check_fact_evidence_id')).label, '42');
      expect(tester.getSemantics(find.bySemanticsIdentifier('evidence_check_fact_case')).label, 'This case');
      expect(find.bySemanticsIdentifier('evidence_check_other_case'), findsNothing);
      handle.dispose();
    });

    testWidgets('a match on another case says so', (tester) async {
      final handle = tester.ensureSemantics();
      await tester.pumpWidget(_app(EvidenceVerdict(result: match(7), incidentId: 1)));
      expect(tester.getSemantics(find.bySemanticsIdentifier('evidence_check_fact_case')).label, 'Another case (#7)');
      expect(find.bySemanticsIdentifier('evidence_check_other_case'), findsOneWidget);
      handle.dispose();
    });

    testWidgets('no match is not called tampering', (tester) async {
      await tester.pumpWidget(_app(EvidenceVerdict(result: {'sha256': 'b' * 64, 'match': false, 'evidence': null}, incidentId: 1)));
      expect(find.text('No match'), findsOneWidget);
      expect(find.textContaining(RegExp('tamper', caseSensitive: false)), findsNothing);
    });
  });

  group('accountReportLines', () {
    final now = DateTime(2026, 12, 12, 10, 30);

    test('adds up Neo4j and PostgreSQL edges per counterparty', () {
      final d = _account();
      expect(d.payers.map((c) => c.id), ['V1', 'V2']);
      expect(d.payers.first.total, 2000);
      final lines = accountReportLines('MULE01', d, now: now, sharedBy: 'QA');
      expect(lines, contains('  V1  ₹2 K\n  V2  ₹500'));
      expect(lines, contains('  CASH01  ₹98 K'));
    });

    test('no score line without a server score', () {
      final lines = accountReportLines('MULE01', _account(), now: now, sharedBy: 'QA');
      expect(lines.where((l) => l.contains('score')), isEmpty);
      expect(lines, contains('Received: ₹1 L from 2 accounts'));
    });

    test('the server score and its reasons when there is one', () {
      final d = _account(risk: {'score': 91, 'tier': 'high', 'reasons': ['Paid out 98% within the hour']});
      final lines = accountReportLines('MULE01', d, now: now, sharedBy: 'QA');
      expect(lines, containsAllInOrder(['High risk: score 91 of 100', '- Paid out 98% within the hour']));
      expect(lines, contains('Shared by QA on 12 Dec 2026, 10:30.'));
    });
  });

  group('AccountReportScreen', () {
    testWidgets('fits a 320 px phone and shows the score', (tester) async {
      _narrowPhone(tester);
      final handle = tester.ensureSemantics();
      final d = _account(risk: {'score': 91, 'tier': 'high', 'reasons': ['Paid out 98% within the hour']});
      await tester.pumpWidget(MaterialApp(home: AccountReportScreen(accountId: 'MULE01', data: d)));
      expect(tester.takeException(), isNull);
      expect(find.text('High risk, score 91 of 100'), findsOneWidget);
      for (final id in [
        'account_report_title',
        'account_report_score',
        'account_report_reason_0',
        'account_report_fact_received',
        'account_report_share',
      ]) {
        expect(find.bySemanticsIdentifier(id), findsOneWidget, reason: id);
      }
      expect(find.text('Passed on'), findsOneWidget);
      expect(find.text('V1'), findsOneWidget);
      expect(find.text('CASH01'), findsOneWidget);
      handle.dispose();
    });

    testWidgets('says "Not scored yet" instead of a number', (tester) async {
      _narrowPhone(tester);
      final handle = tester.ensureSemantics();
      await tester.pumpWidget(MaterialApp(home: AccountReportScreen(accountId: 'MULE01', data: _account())));
      expect(tester.takeException(), isNull);
      expect(find.bySemanticsIdentifier('account_report_not_scored'), findsOneWidget);
      expect(find.bySemanticsIdentifier('account_report_score'), findsNothing);
      expect(find.text('Reasons for the score'), findsNothing);
      handle.dispose();
    });
  });
}
