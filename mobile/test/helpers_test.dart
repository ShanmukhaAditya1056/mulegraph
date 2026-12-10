// Pure helpers: money, counts, times, labels and the app-lock decisions.
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/services/security.dart';
import 'package:mobile/widgets/mg_ui.dart';

void main() {
  group('formatRupees', () {
    test('uses crore, lakh and thousand like Indian banking apps', () {
      expect(formatRupees(279000000), '₹27.9 Cr');
      expect(formatRupees(10000000), '₹1 Cr');
      expect(formatRupees(250000), '₹2.5 L');
      expect(formatRupees(9800), '₹9.8 K');
      expect(formatRupees(500), '₹500');
      expect(formatRupees(0), '₹0');
    });

    test('drops decimals once the number is 100 or more', () {
      expect(formatRupees(1234500000), '₹123 Cr');
    });
  });

  group('formatCount', () {
    test('groups thousands with commas', () {
      expect(formatCount(9124), '9,124');
      expect(formatCount(1000000), '1,000,000');
      expect(formatCount(999), '999');
      expect(formatCount(0), '0');
    });
  });

  group('times', () {
    test('relativeTime reads naturally', () {
      final now = DateTime.now();
      expect(relativeTime(now.subtract(const Duration(seconds: 20))), 'Just now');
      expect(relativeTime(now.subtract(const Duration(minutes: 5))), '5 min ago');
      expect(relativeTime(now.subtract(const Duration(hours: 1))), '1 hour ago');
      expect(relativeTime(now.subtract(const Duration(hours: 3))), '3 hours ago');
      expect(relativeTime(now.subtract(const Duration(days: 1))), 'Yesterday');
      expect(relativeTime(now.subtract(const Duration(days: 3))), '3 days ago');
    });

    test('older than a week shows the date', () {
      expect(relativeTime(DateTime(2026, 1, 5)), '5 Jan');
    });

    test('formatMinutes picks seconds, minutes or hours', () {
      expect(formatMinutes(0.25), '15 seconds');
      expect(formatMinutes(1 / 60), '1 second');
      expect(formatMinutes(1), '1 minute');
      expect(formatMinutes(4), '4 minutes');
      expect(formatMinutes(60), '1 hour');
      expect(formatMinutes(90), '1.5 hours');
    });

    test('dates and clock times', () {
      final d = DateTime(2026, 12, 10, 9, 5);
      expect(longDate(d), '10 Dec 2026');
      expect(clockTime(d), '09:05');
      expect(dateTimeLabel(d), '10 Dec 2026, 09:05');
    });

    test('API timestamps are UTC and shown in local time', () {
      final t = parseTime('2026-12-10T10:00:00Z')!;
      expect(t.isUtc, isFalse);
      expect(t.toUtc(), DateTime.utc(2026, 12, 10, 10));
      expect(parseTime(null), isNull);
      expect(parseTime('not a date'), isNull);
    });

    test('toDouble accepts numbers and numeric text', () {
      expect(toDouble(5), 5.0);
      expect(toDouble('12.5'), 12.5);
      expect(toDouble(null), 0);
      expect(toDouble('abc'), 0);
    });
  });

  group('risk tiers', () {
    test('tierLabel', () {
      expect(tierLabel('high'), 'High risk');
      expect(tierLabel('medium'), 'Medium risk');
      expect(tierLabel('low'), 'Low risk');
      expect(tierLabel('unknown'), 'Low risk');
    });
  });

  group('app lock', () {
    test('lock-after labels', () {
      expect(lockAfterLabel(0), 'Immediately');
      expect(lockAfterLabel(1), 'After 1 minute');
      expect(lockAfterLabel(2), 'After 2 minutes');
      expect(lockAfterLabel(5), 'After 5 minutes');
      expect(AppSecurity.lockAfterChoices, [0, 1, 2, 5]);
    });

    bool lock({bool enabled = true, bool signedIn = true, bool locked = false, int awaySeconds = 0, int after = 2}) =>
        shouldLockOnReturn(
          lockEnabled: enabled,
          signedIn: signedIn,
          alreadyLocked: locked,
          away: Duration(seconds: awaySeconds),
          lockAfterMinutes: after,
        );

    test('locks after being away at least the chosen time', () {
      expect(lock(awaySeconds: 120), isTrue);
      expect(lock(awaySeconds: 600), isTrue);
      expect(lock(awaySeconds: 119), isFalse);
    });

    test('"Immediately" locks on any return', () {
      expect(lock(after: 0, awaySeconds: 0), isTrue);
      expect(lock(after: 0, awaySeconds: 1), isTrue);
    });

    test('never locks when switched off, signed out, or already locked', () {
      expect(lock(enabled: false, awaySeconds: 3600), isFalse);
      expect(lock(signedIn: false, awaySeconds: 3600), isFalse);
      expect(lock(locked: true, awaySeconds: 3600), isFalse);
    });

    test('auto sign-out after 30 minutes without a touch', () {
      final last = DateTime(2026, 12, 10, 9, 0);
      expect(AppSecurity.idleLimit, const Duration(minutes: 30));
      expect(isIdleTooLong(last, last.add(const Duration(minutes: 29, seconds: 59))), isFalse);
      expect(isIdleTooLong(last, last.add(const Duration(minutes: 30))), isTrue);
      expect(isIdleTooLong(last, last.add(const Duration(hours: 5))), isTrue);
    });

    test('screen protection is on unless the dev screenshot flag is set', () {
      expect(AppSecurity.screenProtection, isTrue);
    });
  });
}
