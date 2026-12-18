import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';

import 'api_service.dart';

// Roles, as in the API (api/src/lib/roles.ts). The API enforces them; here they only decide what to show.
const roleNames = {
  'investigator': 'Investigator',
  'supervisor': 'Supervisor',
  'bank_analyst': 'Bank analyst',
  'admin': 'Admin',
  'auditor': 'Auditor',
};

const caseReaders = ['investigator', 'supervisor', 'admin', 'auditor'];
const caseWorkers = ['investigator', 'supervisor'];
const simulatorUsers = ['investigator', 'supervisor', 'admin'];

/// The signed-in person as GET /api/me describes them.
class Profile {
  const Profile({required this.name, required this.email, this.role, this.orgName, this.active = true, this.isCustomer = false});

  factory Profile.fromJson(Map<String, dynamic> json) => Profile(
        name: json['name']?.toString() ?? '',
        email: json['email']?.toString() ?? '',
        role: json['role'] as String?,
        orgName: json['orgName'] as String?,
        active: json['active'] != false,
      );

  final String name;
  final String email;
  final String? role; // null: waiting for an Admin
  final String? orgName;
  final bool active;

  /// A bank customer, not staff: the staff routes refuse them, so they get the customer screens.
  final bool isCustomer;

  String? get roleName => roleNames[role];
  bool get canReadCases => active && caseReaders.contains(role);
  bool get canWorkCases => active && caseWorkers.contains(role);
  bool get canSimulate => active && simulatorUsers.contains(role);
  bool get isAdmin => active && role == 'admin';
  bool get isSupervisor => active && role == 'supervisor';
  bool get isBankDesk => active && role == 'bank_analyst';
}

enum AccessState { loading, ready, waiting, disabled, failed, customer }

/// Role and organisation of whoever is signed in, loaded from the API. The app shows the tabs only when
/// [state] is ready; the API enforces every permission, this decides what is worth showing.
class MyAccess extends ChangeNotifier {
  MyAccess._() {
    onAccessChanged = () => load();
  }
  static final MyAccess instance = MyAccess._();

  Profile? profile;
  AccessState state = AccessState.loading;
  int _generation = 0;

  bool get canReadCases => state == AccessState.ready && (profile?.canReadCases ?? false);
  bool get canWorkCases => state == AccessState.ready && (profile?.canWorkCases ?? false);
  bool get canSimulate => state == AccessState.ready && (profile?.canSimulate ?? false);
  bool get isAdmin => state == AccessState.ready && (profile?.isAdmin ?? false);
  bool get isSupervisor => state == AccessState.ready && (profile?.isSupervisor ?? false);
  bool get isBankDesk => state == AccessState.ready && (profile?.isBankDesk ?? false);

  Future<void> load() async {
    final generation = ++_generation;
    final uid = FirebaseAuth.instance.currentUser?.uid;
    // Keep what is on screen while a background reload runs; show "checking" only the first time.
    if (profile == null) {
      state = AccessState.loading;
      notifyListeners();
    }
    Profile? loaded;
    var failed = false;
    try {
      loaded = await _fetch();
    } catch (_) {
      failed = true;
    }
    // Someone else signed in, or a newer load started: this answer is stale.
    if (generation != _generation || uid != FirebaseAuth.instance.currentUser?.uid) return;
    if (failed || loaded == null) {
      state = AccessState.failed;
    } else {
      profile = loaded;
      state = loaded.isCustomer
          ? AccessState.customer
          : !loaded.active
          ? AccessState.disabled
          : loaded.role == null
              ? AccessState.waiting
              : AccessState.ready;
    }
    notifyListeners();
  }

  Future<Profile> _fetch() async {
    final api = ApiService();
    try {
      return Profile.fromJson(await api.fetchMe());
    } on ApiException catch (e) {
      if (e.code == 'customer_account') return const Profile(name: '', email: '', isCustomer: true);
      // A token issued before the email was verified still says "unverified": get a fresh one and ask again.
      if (e.statusCode != 403 || e.code != 'email_not_verified') rethrow;
      await FirebaseAuth.instance.currentUser?.getIdToken(true);
      return Profile.fromJson(await api.fetchMe());
    }
  }

  /// On sign-out, so the next person never sees someone else's access. [quiet] skips the
  /// notification, for use while a widget is being built.
  void clear({bool quiet = false}) {
    _generation++;
    profile = null;
    state = AccessState.loading;
    if (!quiet) notifyListeners();
  }
}
