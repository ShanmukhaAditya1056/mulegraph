// Customer screens: money formatting, report checks and wording, and who counts as a customer.
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/screens/customer_home.dart' show inr;
import 'package:mobile/screens/customer_report.dart' show reportFileProblem, reportReady, reportStatusText;
import 'package:mobile/services/access.dart';

void main() {
  group('inr', () {
    test('groups digits the Indian way', () {
      expect(inr(0), '₹0.00');
      expect(inr(999.5), '₹999.50');
      expect(inr(1234), '₹1,234.00');
      expect(inr(12345.6), '₹12,345.60');
      expect(inr(1234567.5), '₹12,34,567.50');
      expect(inr(-250), '−₹250.00');
    });
    test('unknown is a dash, not zero', () => expect(inr(null), '—'));
  });

  group('report files', () {
    test('accepts PNG, JPEG and PDF within 5 MB', () {
      expect(reportFileProblem('shot.png', 1000), isNull);
      expect(reportFileProblem('Scan.PDF', 1000), isNull);
      expect(reportFileProblem('a.jpeg', 5 * 1024 * 1024), isNull);
    });
    test('refuses other types, empty and oversize files', () {
      expect(reportFileProblem('virus.exe', 10), contains('only PNG'));
      expect(reportFileProblem('noextension', 10), contains('only PNG'));
      expect(reportFileProblem('empty.png', 0), contains('empty'));
      expect(reportFileProblem('big.png', 5 * 1024 * 1024 + 1), contains('over 5 MB'));
    });
  });

  group('report ready', () {
    test('needs every answer, the declaration and the captcha', () {
      expect(reportReady(answers: ['a', 'b'], declared: true, captchaToken: 't'), isTrue);
      expect(reportReady(answers: ['a', ' '], declared: true, captchaToken: 't'), isFalse);
      expect(reportReady(answers: ['a', null], declared: true, captchaToken: 't'), isFalse);
      expect(reportReady(answers: ['a', 'b'], declared: false, captchaToken: 't'), isFalse);
      expect(reportReady(answers: ['a', 'b'], declared: true, captchaToken: null), isFalse);
    });
  });

  group('report status wording', () {
    test('has exactly the four statuses a customer may see', () {
      expect(reportStatusText.keys.toSet(), {'received', 'verified', 'not_accepted', 'withdrawn'});
    });
    test('never mentions trust, match, score or a reason', () {
      for (final text in reportStatusText.values) {
        expect(text, isNot(matches(RegExp(r'trust|match|score|tier|reason|L[012]\b', caseSensitive: false))));
      }
    });
  });

  group('Profile', () {
    test('a staff profile is not a customer', () {
      final p = Profile.fromJson({'name': 'A', 'email': 'a@b', 'role': 'investigator', 'active': true});
      expect(p.isCustomer, isFalse);
      expect(p.canReadCases, isTrue);
    });
    test('a customer profile has no staff permissions', () {
      const p = Profile(name: '', email: '', isCustomer: true);
      expect(p.isCustomer, isTrue);
      expect(p.canReadCases || p.canWorkCases || p.canSimulate || p.isAdmin || p.isSupervisor || p.isBankDesk, isFalse);
    });
  });
}
