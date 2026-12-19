import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:local_auth/local_auth.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../screens/login_screen.dart';
import 'access.dart';
import 'live_alerts.dart';
import 'live_updates.dart';

/// Lets screens navigate from outside the widget tree (lock screen, inactivity sign-out).
final navigatorKey = GlobalKey<NavigatorState>();

/// App lock, screen protection and inactivity sign-out.
///
/// - App lock: when the app opens, and when it comes back after [lockAfter] in the
///   background, the investigator must pass the phone's own face, fingerprint or PIN check.
/// - Screen protection: Android FLAG_SECURE (no screenshots, recordings or recent-apps
///   preview). Only a debug build run with --dart-define=MG_DEV_SCREENSHOTS=true turns it off.
/// - Auto sign-out: after [idleLimit] without a touch, a staff member is signed out (never a customer).
class AppSecurity extends ChangeNotifier with WidgetsBindingObserver {
  AppSecurity._();
  static final AppSecurity instance = AppSecurity._();

  static const idleLimit = Duration(minutes: 30);
  static const lockAfterChoices = [0, 1, 2, 5]; // minutes; 0 = immediately
  static const screenProtection = !bool.fromEnvironment('MG_DEV_SCREENSHOTS');

  static const _enabledKey = 'app_lock_enabled';
  static const _lockAfterKey = 'app_lock_after_minutes';
  static const _channel = MethodChannel('mulegraph/secure');

  final _auth = LocalAuthentication();
  late SharedPreferences _prefs;

  bool deviceSupported = false;
  bool lockEnabled = false;
  int lockAfterMinutes = 2;
  bool locked = false;

  /// Set when the app signed the investigator out on its own; the login screen shows it once.
  String? signOutNotice;

  DateTime? _backgroundedAt;
  DateTime _lastTouch = DateTime.now();
  Timer? _idleCheck;
  bool _authenticating = false;

  bool get _signedIn => FirebaseAuth.instance.currentUser != null;

  Future<void> init() async {
    _prefs = await SharedPreferences.getInstance();
    try {
      deviceSupported = await _auth.isDeviceSupported();
    } catch (_) {
      deviceSupported = false;
    }
    // On by default whenever the phone has a screen lock to check against.
    lockEnabled = deviceSupported && (_prefs.getBool(_enabledKey) ?? true);
    lockAfterMinutes = _prefs.getInt(_lockAfterKey) ?? 2;
    // Firebase restores the saved sign-in shortly after start; wait for it before deciding.
    final restored = await FirebaseAuth.instance.authStateChanges().first;
    locked = lockEnabled && restored != null;
    try {
      await _channel.invokeMethod('setSecure', screenProtection);
    } catch (_) {
      // Not on Android: nothing to set.
    }
    WidgetsBinding.instance.addObserver(this);
    _idleCheck = Timer.periodic(const Duration(minutes: 1), (_) => _checkIdle());
  }

  /// Called on every touch anywhere in the app.
  void touched() => _lastTouch = DateTime.now();

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // The PIN fallback opens a system screen, which pauses the app; that isn't "leaving".
    if (_authenticating) return;
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) {
      _backgroundedAt ??= DateTime.now();
    } else if (state == AppLifecycleState.resumed) {
      final away = _backgroundedAt == null ? Duration.zero : DateTime.now().difference(_backgroundedAt!);
      _backgroundedAt = null;
      if (_checkIdle()) return;
      if (shouldLockOnReturn(
        lockEnabled: lockEnabled,
        signedIn: _signedIn,
        alreadyLocked: locked,
        away: away,
        lockAfterMinutes: lockAfterMinutes,
      )) {
        locked = true;
        notifyListeners();
      }
    }
  }

  /// Signs out after [idleLimit] without a touch. Returns true if it did.
  bool _checkIdle() {
    // Customers stay signed in: they see only their own reports. Staff see other people's data.
    if (MyAccess.instance.state == AccessState.customer) return false;
    if (!_signedIn || !isIdleTooLong(_lastTouch, DateTime.now())) return false;
    signOutNotice = 'Signed out after 30 minutes of inactivity. Sign in again to continue.';
    unawaited(signOutAndShowLogin());
    return true;
  }

  /// Shows the phone's face, fingerprint or PIN prompt. Returns true when it passed.
  Future<bool> authenticate(String reason) async {
    if (_authenticating) return false;
    _authenticating = true;
    try {
      return await _auth.authenticate(localizedReason: reason, persistAcrossBackgrounding: true);
    } catch (_) {
      return false;
    } finally {
      _authenticating = false;
    }
  }

  Future<bool> unlock() async {
    final ok = await authenticate('Unlock MuleGraph');
    if (ok) {
      locked = false;
      touched();
      notifyListeners();
    }
    return ok;
  }

  /// Turning the lock off needs the same check as unlocking, so someone holding an
  /// unlocked phone can't quietly disable it.
  Future<bool> setLockEnabled(bool enabled) async {
    if (!deviceSupported) return false;
    if (!enabled && !await authenticate('Confirm it\'s you to turn off the app lock')) return false;
    lockEnabled = enabled;
    await _prefs.setBool(_enabledKey, enabled);
    notifyListeners();
    return true;
  }

  Future<void> setLockAfter(int minutes) async {
    lockAfterMinutes = minutes;
    await _prefs.setInt(_lockAfterKey, minutes);
    notifyListeners();
  }

  /// Every sign-out goes through here: Firebase, live alerts, the live socket, and the
  /// on-device list of recently checked UPI IDs.
  Future<void> signOutEverywhereLocal() async {
    await FirebaseAuth.instance.signOut();
    await LiveAlerts.instance.stop();
    LiveUpdates.instance.reset();
    MyAccess.instance.clear();
    await _prefs.remove('recent_checks');
    locked = false;
    notifyListeners();
  }

  /// Signs out and replaces every screen with the login screen.
  Future<void> signOutAndShowLogin() async {
    await signOutEverywhereLocal();
    navigatorKey.currentState?.pushAndRemoveUntil(MaterialPageRoute(builder: (_) => const LoginScreen()), (_) => false);
  }

  @override
  void dispose() {
    _idleCheck?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }
}

/// Whether coming back to the app after [away] in the background should lock it.
bool shouldLockOnReturn({
  required bool lockEnabled,
  required bool signedIn,
  required bool alreadyLocked,
  required Duration away,
  required int lockAfterMinutes,
}) =>
    lockEnabled && signedIn && !alreadyLocked && away >= Duration(minutes: lockAfterMinutes);

/// Whether the investigator has gone [AppSecurity.idleLimit] without touching the app.
bool isIdleTooLong(DateTime lastTouch, DateTime now) => now.difference(lastTouch) >= AppSecurity.idleLimit;

String lockAfterLabel(int minutes) => switch (minutes) {
  0 => 'Immediately',
  1 => 'After 1 minute',
  _ => 'After $minutes minutes',
};
