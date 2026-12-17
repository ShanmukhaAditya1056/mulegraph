// Live alerts: which payments become a notification, and how a burst of them is
// folded into one alert instead of one per payment.
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/services/live_alerts.dart';

void main() {
  group('paymentAlert', () {
    Map<String, dynamic> payment(String? level) =>
        {'transaction_id': 'TXN-SIM-1', 'sender_id': 'V1', 'receiver_id': 'MULE01', 'amount': '85234.50', 'risk_level': ?level};

    test('ignores Low, Medium and unrated payments', () {
      expect(paymentAlert(payment('Low')), isNull);
      expect(paymentAlert(payment('Medium')), isNull);
      expect(paymentAlert(payment(null)), isNull);
    });

    test('describes High and Critical payments and points at the receiver', () {
      final high = paymentAlert(payment('High'))!;
      expect(high.title, 'High-risk payment');
      expect(high.body, '₹85.2 K to MULE01');
      expect(high.accountId, 'MULE01');
      expect(paymentAlert(payment('Critical'))!.title, 'Critical-risk payment');
    });
  });

  group('ThrottledCounter', () {
    test('one sound per 30 seconds; the payments in between are counted', () {
      var now = DateTime(2026, 12, 12, 10);
      final counter = ThrottledCounter(clock: () => now);

      expect(counter.add(), (count: 1, sound: true));
      now = now.add(const Duration(seconds: 3));
      expect(counter.add(), (count: 2, sound: false));
      now = now.add(const Duration(seconds: 26));
      expect(counter.add(), (count: 3, sound: false));
      now = now.add(const Duration(seconds: 1)); // 30 s after the first sound
      expect(counter.add(), (count: 1, sound: true));
    });

    test('reset starts over', () {
      final counter = ThrottledCounter(clock: () => DateTime(2026));
      counter.add();
      counter.add();
      counter.reset();
      expect(counter.add(), (count: 1, sound: true));
    });
  });
}
