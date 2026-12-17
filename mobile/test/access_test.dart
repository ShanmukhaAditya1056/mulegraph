// Roles and organisations (MuleGraph 2.0 phase 1): what each role may see on the phone, and the
// waiting page for someone with no role.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:mobile/screens/access_pending_screen.dart';
import 'package:mobile/services/access.dart';

Profile _as(String? role, {bool active = true}) =>
    Profile.fromJson({'name': 'Asha', 'email': 'asha@bank.test', 'role': role, 'orgName': 'Test Bank', 'active': active});

void main() {
  setUpAll(() => GoogleFonts.config.allowRuntimeFetching = false);

  group('Profile', () {
    test('reads the API answer', () {
      final p = _as('supervisor');
      expect(p.role, 'supervisor');
      expect(p.roleName, 'Supervisor');
      expect(p.orgName, 'Test Bank');
    });

    test('investigator and supervisor read and work cases', () {
      for (final role in ['investigator', 'supervisor']) {
        expect(_as(role).canReadCases, isTrue, reason: role);
        expect(_as(role).canWorkCases, isTrue, reason: role);
      }
    });

    test('admin and auditor read cases but cannot open them', () {
      for (final role in ['admin', 'auditor']) {
        expect(_as(role).canReadCases, isTrue, reason: role);
        expect(_as(role).canWorkCases, isFalse, reason: role);
      }
    });

    test('a bank analyst has no case access', () {
      expect(_as('bank_analyst').canReadCases, isFalse);
      expect(_as('bank_analyst').canWorkCases, isFalse);
    });

    test('no role and disabled users have no access and no role name', () {
      expect(_as(null).role, isNull);
      expect(_as(null).roleName, isNull);
      expect(_as(null).canReadCases, isFalse);
      expect(_as('investigator', active: false).canReadCases, isFalse);
      expect(_as('investigator', active: false).canWorkCases, isFalse);
    });
  });

  group('MyAccess', () {
    final access = MyAccess.instance;
    tearDown(() => access.clear(quiet: true));

    test('shows nothing until the role has loaded', () {
      access.profile = _as('investigator');
      expect(access.canWorkCases, isFalse); // state is still loading
      access.state = AccessState.ready;
      expect(access.canWorkCases, isTrue);
    });

    test('clear forgets the previous person', () {
      access.profile = _as('admin');
      access.state = AccessState.ready;
      access.clear(quiet: true);
      expect(access.profile, isNull);
      expect(access.canReadCases, isFalse);
      expect(access.state, AccessState.loading);
    });
  });

  group('AccessPendingScreen', () {
    Future<void> show(WidgetTester tester, AccessState state) async {
      tester.view.physicalSize = const Size(1080, 2200);
      tester.view.devicePixelRatio = 3.0;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(MaterialApp(home: AccessPendingScreen(state: state, email: 'asha@bank.test')));
    }

    testWidgets('says the person is waiting for an Admin and who they are signed in as', (tester) async {
      await show(tester, AccessState.waiting);
      expect(find.text('Waiting for an Admin'), findsOneWidget);
      expect(find.text('Signed in as asha@bank.test'), findsOneWidget);
      expect(find.text('Check again'), findsOneWidget);
      expect(find.text('Sign out and switch account'), findsOneWidget);
    });

    testWidgets('says a disabled account is disabled', (tester) async {
      await show(tester, AccessState.disabled);
      expect(find.text('Your account is disabled'), findsOneWidget);
    });

    testWidgets('says when access could not be checked, instead of claiming a role is missing', (tester) async {
      await show(tester, AccessState.failed);
      expect(find.text("We couldn't check your access"), findsOneWidget);
      expect(find.text('Waiting for an Admin'), findsNothing);
    });
  });
}
