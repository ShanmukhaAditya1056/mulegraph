import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../screens/account_investigation_screen.dart';
import '../screens/case_details_screen.dart';
import '../screens/queue_view.dart' show AlertDetailScreen;
import '../widgets/mg_ui.dart' show formatRupees, toDouble;
import 'access.dart';
import 'api_service.dart';
import 'live_updates.dart';
import 'security.dart' show navigatorKey;

/// Phone notifications for new cases and high-risk payments, fed by [LiveUpdates].
///
/// These arrive while the app is open. In the background, Firebase Cloud Messaging
/// shows the server's push instead (see [_startPush]); it carries IDs only.
/// On the lock screen Android shows only "MuleGraph" and hides amounts and IDs.
class LiveAlerts {
  LiveAlerts._();
  static final LiveAlerts instance = LiveAlerts._();

  static const _paymentNotificationId = 1;
  static const _askedKey = 'notifications_permission_asked';

  final _plugin = FlutterLocalNotificationsPlugin();
  final _throttle = ThrottledCounter();
  final _ownCases = <String>{};
  final _subs = <StreamSubscription<dynamic>>[];
  bool _ready = false;

  /// Starts listening once the investigator is in the app. Safe to call again.
  Future<void> start() async {
    if (_subs.isNotEmpty) return;
    _subs
      ..add(LiveUpdates.instance.newCases.listen(_onNewCase))
      ..add(LiveUpdates.instance.payments.listen(_onPayment));
    try {
      if (!_ready) {
        await _plugin.initialize(
          settings: const InitializationSettings(android: AndroidInitializationSettings('ic_stat_alert')),
          onDidReceiveNotificationResponse: (r) => _open(r.payload),
        );
        _ready = true;
        // Tapped while the app was closed: the app has just been opened by that notification.
        final launch = await _plugin.getNotificationAppLaunchDetails();
        if (launch?.didNotificationLaunchApp ?? false) _open(launch!.notificationResponse?.payload);
      }
      await _askPermissionOnce();
    } catch (_) {
      // No notification support (e.g. tests, other platforms): live screens still update.
    }
    await _startPush();
  }

  /// Gives the server this phone's push address, and opens what a tapped push is about.
  Future<void> _startPush() async {
    try {
      final messaging = FirebaseMessaging.instance;
      final token = await messaging.getToken();
      if (token != null) await ApiService().registerDevice(token);
      _subs
        ..add(messaging.onTokenRefresh.listen((t) => ApiService().registerDevice(t).catchError((_) {})))
        ..add(FirebaseMessaging.onMessageOpenedApp.listen(_openPush));
      final opened = await messaging.getInitialMessage();
      if (opened != null) _openPush(opened);
    } catch (_) {
      // No Google services (some emulators, tests): notifications work while the app is open.
    }
  }

  void _openPush(RemoteMessage m) => _open('${m.data['kind']}:${m.data['id']}');

  /// On sign-out: stop listening and clear every alert, so the next person sees none.
  Future<void> stop() async {
    for (final s in _subs) {
      await s.cancel();
    }
    _subs.clear();
    _ownCases.clear();
    _throttle.reset();
    try {
      // The server's copy of the address stops working, so this phone gets no one else's pushes.
      await FirebaseMessaging.instance.deleteToken();
    } catch (_) {}
    if (_ready) {
      try {
        await _plugin.cancelAll();
      } catch (_) {}
    }
  }

  /// A case this phone just opened: the investigator already knows, so no alert.
  void ownCaseOpened(String caseId) => _ownCases.add(caseId);

  Future<void> _askPermissionOnce() async {
    final prefs = await SharedPreferences.getInstance();
    if (prefs.getBool(_askedKey) ?? false) return;
    await prefs.setBool(_askedKey, true);
    await _plugin
        .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
        ?.requestNotificationsPermission();
  }

  Future<void> _onNewCase(String caseId) async {
    // The socket event can arrive before the API's reply to this phone's own request.
    await Future<void>.delayed(const Duration(seconds: 2));
    // Roles that can't open cases (a bank analyst) get no case alerts: the tap would only be refused.
    if (_ownCases.remove(caseId) || !_ready || _subs.isEmpty || !MyAccess.instance.canReadCases) return;
    await _show(
      id: 1000 + (caseId.hashCode & 0xffff),
      title: 'New case $caseId',
      body: 'Opened just now. Tap to see the details.',
      payload: 'case:$caseId',
    );
  }

  Future<void> _onPayment(Map<String, dynamic> row) async {
    final alert = paymentAlert(row);
    if (alert == null || !_ready) return;
    final (:count, :sound) = _throttle.add();
    // One notification for all of them, updated in place; it only makes a sound once per window.
    await _show(
      id: _paymentNotificationId,
      title: count == 1 ? alert.title : '$count high-risk payments',
      body: count == 1 ? alert.body : 'Latest: ${alert.body}',
      payload: 'account:${alert.accountId}',
      onlyAlertOnce: !sound,
    );
  }

  Future<void> _show(
      {required int id, required String title, required String body, required String payload, bool onlyAlertOnce = false}) async {
    try {
      await _plugin.show(
        id: id,
        title: title,
        body: body,
        payload: payload,
        notificationDetails: NotificationDetails(
          android: AndroidNotificationDetails(
            'live_alerts',
            'Live alerts',
            channelDescription: 'New cases and high-risk payments while MuleGraph is running',
            icon: 'ic_stat_alert',
            importance: Importance.high,
            priority: Priority.high,
            // The lock screen shows only that there is an alert, not its amounts or IDs.
            visibility: NotificationVisibility.private,
            onlyAlertOnce: onlyAlertOnce,
          ),
        ),
      );
    } catch (_) {}
  }

  /// Opens what a tapped notification is about, on top of the current screen.
  void _open(String? payload) {
    if (payload == null || FirebaseAuth.instance.currentUser == null) return;
    final i = payload.indexOf(':');
    if (i < 0) return;
    final kind = payload.substring(0, i);
    final id = payload.substring(i + 1);
    final Widget? screen = switch (kind) {
      'case' => MyAccess.instance.canReadCases ? CaseDetailsScreen(caseId: id) : null,
      'account' => AccountInvestigationScreen(accountId: id),
      'alert' => MyAccess.instance.canReadCases && int.tryParse(id) != null ? AlertDetailScreen(alertId: int.parse(id)) : null,
      _ => null,
    };
    if (screen != null) navigatorKey.currentState?.push(MaterialPageRoute(builder: (_) => screen));
  }
}

/// Notification text for a live payment, or null unless the server rated it High or Critical.
({String title, String body, String accountId})? paymentAlert(Map<String, dynamic> row) {
  final level = row['risk_level']?.toString();
  if (level != 'High' && level != 'Critical') return null;
  final receiver = row['receiver_id']?.toString() ?? '';
  if (receiver.isEmpty) return null;
  return (
    title: '$level-risk payment',
    body: '${formatRupees(toDouble(row['amount']))} to $receiver',
    accountId: receiver,
  );
}

/// Counts events and allows one noisy alert per [window]; events in between only
/// raise the count, so a burst of payments becomes one notification, not dozens.
class ThrottledCounter {
  ThrottledCounter({this.window = const Duration(seconds: 30), DateTime Function()? clock})
      : _clock = clock ?? DateTime.now;

  final Duration window;
  final DateTime Function() _clock;
  DateTime? _alertedAt;
  int _count = 0;

  /// Records one event: how many there have been since the last sound, and whether
  /// this one should make a sound.
  ({int count, bool sound}) add() {
    final now = _clock();
    if (_alertedAt == null || now.difference(_alertedAt!) >= window) {
      _alertedAt = now;
      _count = 1;
      return (count: 1, sound: true);
    }
    _count++;
    return (count: _count, sound: false);
  }

  void reset() {
    _alertedAt = null;
    _count = 0;
  }
}
