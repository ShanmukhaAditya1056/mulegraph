// The "My reports" header and cards fit a narrow phone in every status.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:mobile/screens/customer_report.dart' show reportStatusText;
import 'package:mobile/widgets/customer_ui.dart';

void main() {
  setUpAll(() => GoogleFonts.config.allowRuntimeFetching = false);

  testWidgets('cards and totals fit at 320 wide', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 700);
    addTearDown(tester.view.reset);
    final reports = [
      for (final status in reportStatusText.keys)
        <String, dynamic>{'ref': 'MG-C-2026-$status', 'status': status, 'bank': 'Other / not sure', 'utr': 'U' * 30, 'amount': 99999999, 'submittedAt': '2026-12-19T10:00:00Z', 'files': 3, 'canWithdraw': true},
    ];
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: SingleChildScrollView(
          child: Column(children: [
            ColoredBox(color: Colors.black, child: ReportSummary(reports)),
            for (final r in reports) ReportCard(report: r, statusText: reportStatusText[r['status']]!, onMessages: () {}, onWithdraw: () {}),
          ]),
        ),
      ),
    ));
    expect(tester.takeException(), isNull);
    expect(find.text('Withdraw this report'), findsNWidgets(4));
  });
}
