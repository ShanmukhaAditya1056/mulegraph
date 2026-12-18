import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform, SocketException;
import 'package:http/http.dart' as http;
import 'package:firebase_auth/firebase_auth.dart';

/// An API call that failed. [message] is safe to show to the investigator.
class ApiException implements Exception {
  ApiException(this.message, {this.statusCode, this.code});
  final String message;
  final int? statusCode;

  /// The API's machine-readable reason, e.g. `role_not_assigned`, when it sent one.
  final String? code;

  @override
  String toString() => message;
}

/// Codes the API sends when the signed-in person has no role, lost it, or was disabled.
const accessChangedCodes = ['role_not_assigned', 'role_not_allowed', 'account_disabled'];

/// Set by [MyAccess] so a refused request reloads the person's role.
void Function()? onAccessChanged;

class ApiService {
  // Override with --dart-define=API_BASE_URL=... (e.g. http://localhost:5000/api for a
  // USB-connected phone after `adb reverse tcp:5000 tcp:5000`).
  // Otherwise: 10.0.2.2 for the Android emulator, localhost elsewhere.
  static const _overrideUrl = String.fromEnvironment('API_BASE_URL');

  static String get baseUrl {
    if (_overrideUrl.isNotEmpty) return _overrideUrl;
    try {
      if (Platform.isAndroid) {
        return 'http://10.0.2.2:5000/api';
      }
    } catch (e) {
      // Fallback for Web where Platform.isAndroid throws
    }
    return 'http://localhost:5000/api';
  }

  Future<Map<String, String>> _getHeaders() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user != null) {
      final token = await user.getIdToken();
      return {
        'Content-Type': 'application/json',
        'X-Client': 'android',
        'Authorization': 'Bearer $token',
      };
    }
    return {'Content-Type': 'application/json', 'X-Client': 'android'};
  }

  /// Sends a request and returns the decoded JSON body. Failures become an
  /// [ApiException] carrying the API's own `error` text when it sent one.
  Future<dynamic> _send(String method, String path,
      {Object? body, int okStatus = 200, int? alsoOk, Map<String, String>? extraHeaders}) async {
    final headers = {...await _getHeaders(), ...?extraHeaders};
    final uri = Uri.parse('$baseUrl$path');
    final http.Response response;
    try {
      response = await (switch (method) {
        'POST' => http.post(uri, headers: headers, body: json.encode(body)),
        'PATCH' => http.patch(uri, headers: headers, body: json.encode(body)),
        'PUT' => http.put(uri, headers: headers, body: json.encode(body)),
        'DELETE' => http.delete(uri, headers: headers),
        _ => http.get(uri, headers: headers),
      })
          .timeout(const Duration(seconds: 15));
    } on TimeoutException {
      throw ApiException("The server didn't answer in time. Try again.");
    } on SocketException {
      throw ApiException("Can't reach the MuleGraph server. Check that it's running and you're on the same network.");
    } on http.ClientException {
      throw ApiException("Can't reach the MuleGraph server. Check that it's running and you're on the same network.");
    }
    if (response.statusCode != okStatus && response.statusCode != alsoOk) {
      String? apiError;
      String? code;
      try {
        final body = json.decode(response.body) as Map<String, dynamic>;
        apiError = body['error'] as String?;
        code = body['code'] as String?;
      } catch (_) {}
      // An Admin changed this person's access while the app was open: look again.
      if (response.statusCode == 403 && accessChangedCodes.contains(code)) onAccessChanged?.call();
      throw ApiException(apiError ?? 'Something went wrong (${response.statusCode}). Try again.',
          statusCode: response.statusCode, code: code);
    }
    return json.decode(response.body);
  }

  Future<dynamic> _getJson(String path) => _send('GET', path);

  static String _id(String id) => Uri.encodeComponent(id);

  // ── Customer module (the customer's own routes: /customer/*) ──
  /// Makes the customers row for the signed-in person. The server decides the role, never the app.
  Future<void> registerCustomer(String displayName) async => await _send('POST', '/auth/customer/register-complete',
      body: {'displayName': displayName}, okStatus: 201, alsoOk: 200);

  Future<Map<String, dynamic>> customerMe() async => await _getJson('/customer/me') as Map<String, dynamic>;

  /// The customers row, made on the first call if the sign-up was interrupted.
  Future<Map<String, dynamic>> customerMeEnsured() async {
    try {
      return await customerMe();
    } on ApiException catch (e) {
      if (e.code != 'not_a_customer') rethrow;
      await registerCustomer(FirebaseAuth.instance.currentUser?.displayName ?? '');
      return customerMe();
    }
  }

  Future<void> customerPhoneStart(String phone) async =>
      await _send('POST', '/customer/me/phone/start', body: {'phone': phone}, okStatus: 202);

  Future<void> customerPhoneConfirm(String code) async =>
      await _send('POST', '/customer/me/phone/confirm', body: {'code': code});

  Future<void> customerRevokeSessions() async => await _send('POST', '/customer/me/sessions/revoke', body: {});

  Future<void> customerDeactivate() async => await _send('POST', '/customer/me/deactivate', body: {});

  Future<void> customerRename(String name) async => await _send('PATCH', '/customer/me', body: {'displayName': name});

  Future<List<dynamic>> customerBanks() async =>
      ((await _getJson('/customer/banks') as Map<String, dynamic>)['banks'] as List<dynamic>?) ?? [];

  // Reports: a customer reports a scam payment and leaves; the bank takes it from there.
  Future<Map<String, dynamic>> customerFileReport(Map<String, dynamic> report, String idempotencyKey) async =>
      await _send('POST', '/customer/reports', body: report, okStatus: 201, alsoOk: 200, extraHeaders: {'Idempotency-Key': idempotencyKey})
          as Map<String, dynamic>;

  Future<List<dynamic>> customerReports() async =>
      ((await _getJson('/customer/reports') as Map<String, dynamic>)['reports'] as List<dynamic>?) ?? [];

  Future<List<Map<String, dynamic>>> customerNotifications() async =>
      ((await _getJson('/customer/notifications') as Map<String, dynamic>)['notifications'] as List).cast<Map<String, dynamic>>();

  Future<void> customerReadNotifications() async => await _send('POST', '/customer/notifications/read', body: {});

  Future<List<Map<String, dynamic>>> customerMessages(String ref) async =>
      ((await _getJson('/customer/reports/${_id(ref)}/messages') as Map<String, dynamic>)['messages'] as List).cast<Map<String, dynamic>>();

  Future<void> customerSendMessage(String ref, String text) async =>
      await _send('POST', '/customer/reports/${_id(ref)}/messages', body: {'body': text}, okStatus: 201);

  Future<void> customerSetEmailUpdates(bool on) async => await _send('PUT', '/customer/me/preferences', body: {'emailUpdates': on});

  Future<Map<String, dynamic>> customerExport() async => await _getJson('/customer/me/export') as Map<String, dynamic>;

  Future<void> customerRequestErasure() async => await _send('POST', '/customer/me/deletion', body: {}, okStatus: 202);

  Future<void> customerWithdrawReport(String ref) async => await _send('POST', '/customer/reports/${_id(ref)}/withdraw', body: {});

  /// Attaches one screenshot or PDF (raw bytes). The server decides the real type from the bytes.
  Future<void> customerUploadEvidence(String ref, List<int> bytes, String name, String mime) async {
    final headers = {...await _getHeaders(), 'Content-Type': mime};
    final uri = Uri.parse('$baseUrl/customer/reports/${_id(ref)}/evidence?name=${Uri.encodeQueryComponent(name)}');
    final http.Response response;
    try {
      response = await http.post(uri, headers: headers, body: bytes).timeout(const Duration(seconds: 60));
    } on TimeoutException {
      throw ApiException("The server didn't answer in time. Try again.");
    } on SocketException {
      throw ApiException("Can't reach the MuleGraph server. Check that it's running and you're on the same network.");
    } on http.ClientException {
      throw ApiException("Can't reach the MuleGraph server. Check that it's running and you're on the same network.");
    }
    if (response.statusCode != 201) {
      String? apiError;
      try {
        apiError = (json.decode(response.body) as Map<String, dynamic>)['error'] as String?;
      } catch (_) {}
      throw ApiException(apiError ?? 'The file could not be uploaded (${response.statusCode}).', statusCode: response.statusCode);
    }
  }

  // ── Appeals, tags, access report, case PDF, payer warning, push ──
  Future<List<Map<String, dynamic>>> fetchAppeals() async =>
      ((await _getJson('/appeals') as Map<String, dynamic>)['appeals'] as List).cast<Map<String, dynamic>>();

  Future<void> fileAppeal(int actionId, String reason) async =>
      await _send('POST', '/appeals', body: {'action_id': actionId, 'reason': reason}, okStatus: 201);

  Future<void> decideAppeal(int id, String decision, String note) async =>
      await _send('POST', '/appeals/$id/decision', body: {'decision': decision, 'note': note});

  Future<void> uploadAppealFile(int id, List<int> bytes, String name) async {
    final r = await http
        .post(Uri.parse('$baseUrl/appeals/$id/files?name=${Uri.encodeQueryComponent(name)}'),
            headers: {...await _getHeaders(), 'Content-Type': 'application/octet-stream'}, body: bytes)
        .timeout(const Duration(seconds: 60));
    if (r.statusCode == 201) return;
    String? apiError;
    try {
      apiError = (json.decode(r.body) as Map<String, dynamic>)['error'] as String?;
    } catch (_) {}
    throw ApiException(apiError ?? 'The file could not be uploaded (${r.statusCode}).', statusCode: r.statusCode);
  }

  Future<List<int>> appealFile(int id, int fileId) async {
    final r = await http.get(Uri.parse('$baseUrl/appeals/$id/files/$fileId'), headers: await _getHeaders()).timeout(const Duration(seconds: 60));
    if (r.statusCode != 200) throw ApiException('The file could not be downloaded (${r.statusCode}).', statusCode: r.statusCode);
    return r.bodyBytes;
  }

  Future<Map<String, dynamic>> fetchAccountTags(String accountId) async =>
      await _getJson('/accounts/${_id(accountId)}/tags') as Map<String, dynamic>;

  Future<void> addAccountTag(String accountId, String tag, String reason) async =>
      await _send('POST', '/accounts/${_id(accountId)}/tags', body: {'tag': tag, 'reason': reason}, okStatus: 201);

  /// Answers 204 with no body, so it does not go through [_send].
  Future<void> removeAccountTag(String accountId, String tag) async {
    final r = await http.delete(Uri.parse('$baseUrl/accounts/${_id(accountId)}/tags/$tag'), headers: await _getHeaders());
    if (r.statusCode != 204) throw ApiException('The tag could not be removed (${r.statusCode}).', statusCode: r.statusCode);
  }

  Future<List<Map<String, dynamic>>> fetchAccessReport() async =>
      ((await _getJson('/access-report') as Map<String, dynamic>)['views'] as List).cast<Map<String, dynamic>>();

  /// Makes the case's PDF on the server (which registers its hash as evidence) and returns the file.
  Future<List<int>> casePdf(String caseId) async {
    final made = await _send('POST', '/reports/case/${_id(caseId)}', body: {}, okStatus: 201) as Map<String, dynamic>;
    final r = await http
        .get(Uri.parse('$baseUrl/reports/${made['id']}/download'), headers: await _getHeaders())
        .timeout(const Duration(seconds: 60));
    if (r.statusCode != 200) throw ApiException('The report could not be downloaded (${r.statusCode}).', statusCode: r.statusCode);
    return r.bodyBytes;
  }

  Future<Map<String, dynamic>> customerRecipientCheck(String upi) async =>
      await _getJson('/customer/recipient-check?upi=${Uri.encodeQueryComponent(upi)}') as Map<String, dynamic>;

  /// Answers 204 with no body.
  Future<void> registerDevice(String token) async {
    await http.post(Uri.parse('$baseUrl/me/devices'), headers: await _getHeaders(), body: json.encode({'token': token}));
  }

  // ── Dashboard ──
  Future<Map<String, dynamic>> fetchDashboardStats() async =>
      await _getJson('/dashboard/stats') as Map<String, dynamic>;

  Future<List<dynamic>> fetchWeeklyVolume() async => await _getJson('/dashboard/weekly-volume') as List<dynamic>;

  Future<List<dynamic>> fetchRecentTransactions() async =>
      await _getJson('/dashboard/recent-transactions') as List<dynamic>;

  /// Signals computed from payments: fast cash-outs and pass-through accounts.
  Future<List<dynamic>> fetchSignals() async => await _getJson('/dashboard/alerts') as List<dynamic>;

  // ── Accounts ──
  /// Resolves an account ID or UPI ID to an account ID. Throws 404 when unknown.
  Future<String> lookupAccount(String query) async {
    final data = await _getJson('/accounts/lookup?q=${Uri.encodeQueryComponent(query)}') as Map<String, dynamic>;
    return data['account_id'] as String;
  }

  Future<Map<String, dynamic>> fetchAccount(String accountId) async =>
      await _getJson('/accounts/${_id(accountId)}') as Map<String, dynamic>;

  /// Payments between this account and its direct counterparties.
  Future<List<dynamic>> fetchAccountNetwork(String accountId) async =>
      ((await _getJson('/accounts/${_id(accountId)}/network') as Map<String, dynamic>)['edges'] as List<dynamic>?) ??
      [];

  /// The account's latest [limit] payments in or out, newest first.
  Future<List<dynamic>> fetchAccountTimeline(String accountId, {int limit = 300}) async =>
      ((await _getJson('/accounts/${_id(accountId)}/timeline?order=desc&limit=$limit') as Map<String, dynamic>)['timeline']
          as List<dynamic>?) ??
      [];

  /// Every account ranked by suspect score: {accounts, total, counts: {high, medium, low}}.
  /// [query] matches part of an account ID or UPI ID; [tier] is high, medium, low or null for all.
  Future<Map<String, dynamic>> searchAccounts({String query = '', String? tier, int offset = 0, int limit = 30}) async {
    final params = {
      if (query.isNotEmpty) 'q': query,
      'tier': ?tier,
      'offset': '$offset',
      'limit': '$limit',
    };
    return await _getJson('/accounts/search?${Uri(queryParameters: params).query}') as Map<String, dynamic>;
  }

  /// The model's view of one account: {risk_level, overall_score 0-1, flagged, explanations, model, scored_at}.
  /// Without scored_at the model hasn't scored the account and the other figures are placeholders.
  Future<Map<String, dynamic>> fetchAccountAnalysis(String accountId) async =>
      await _getJson('/analysis/${_id(accountId)}') as Map<String, dynamic>;

  // ── Evidence ──
  /// Whether a file with this SHA-256 is registered as evidence: {sha256, match, evidence}.
  Future<Map<String, dynamic>> verifyEvidence(String sha256) async =>
      await _getJson('/evidence/verify?sha256=${Uri.encodeQueryComponent(sha256)}') as Map<String, dynamic>;

  // ── Payments ──
  /// One page of payments, newest first: {transactions, total, page, totalPages}.
  /// [search] matches part of a payment ID or account ID.
  Future<Map<String, dynamic>> fetchTransactions({int page = 1, String search = '', int limit = 30}) async {
    final params = {'page': '$page', 'limit': '$limit', if (search.isNotEmpty) 'search': search};
    return await _getJson('/transactions?${Uri(queryParameters: params).query}') as Map<String, dynamic>;
  }

  // ── Cases ──
  /// Returns the incidents response: {cases, total, ...}. With [mine], only cases
  /// opened by the signed-in investigator (the same list the web app shows).
  /// [status] (new, triage, investigating, escalated, action_pending, action_taken, closed) and [risk] (the amount band: Critical, High, Medium, Low) narrow the
  /// list the same way as the web app's filters; null means all.
  Future<Map<String, dynamic>> fetchIncidentsPage({bool mine = false, int limit = 50, String? status, String? risk}) async {
    final params = {'limit': '$limit', if (mine) 'mine': 'true', 'status': ?status, 'risk': ?risk};
    return await _getJson('/incidents?${Uri(queryParameters: params).query}') as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> fetchCase(String caseId) async =>
      await _getJson('/incidents/${_id(caseId)}') as Map<String, dynamic>;

  Future<Map<String, dynamic>> createIncident(Map<String, dynamic> data) async =>
      await _send('POST', '/incidents', body: data, okStatus: 201) as Map<String, dynamic>;

  /// Moves a case along its state machine, assigns it or closes it: [change] holds status, owner, priority, disposition.
  Future<Map<String, dynamic>> changeCase(String caseId, Map<String, dynamic> change) async =>
      await _send('PATCH', '/incidents/${_id(caseId)}', body: change) as Map<String, dynamic>;

  Future<List<Map<String, dynamic>>> fetchCaseEvents(String caseId) async =>
      (await _getJson('/incidents/${_id(caseId)}/events') as List).cast<Map<String, dynamic>>();

  Future<void> commentOnCase(String caseId, String comment) async =>
      await _send('POST', '/incidents/${_id(caseId)}/events', body: {'comment': comment}, okStatus: 201);

  // ── Alert queue ──
  /// Live alerts, highest priority first: {alerts, total}. [mine] keeps those assigned to the signed-in person.
  Future<Map<String, dynamic>> fetchQueue({bool mine = false}) async =>
      await _getJson('/alerts?limit=100${mine ? '&mine=true' : ''}') as Map<String, dynamic>;

  Future<Map<String, dynamic>> fetchAlert(int id) async => await _getJson('/alerts/$id') as Map<String, dynamic>;

  /// One triage step: assign, snooze, dismiss or escalate. Returns the changed alert.
  Future<Map<String, dynamic>> triageAlert(int id, String action, [Map<String, dynamic> body = const {}]) async =>
      await _send('POST', '/alerts/$id/$action', body: body) as Map<String, dynamic>;

  /// Opens a case from an alert. Asking twice returns the same case.
  Future<Map<String, dynamic>> openCaseFromAlert(int id) async =>
      await _send('POST', '/alerts/$id/case', body: {}, okStatus: 201, alsoOk: 200) as Map<String, dynamic>;

  // ── Bank actions ──
  /// Requests the signed-in person can see; [status] such as requested (needs a checker) or approved (waits for the bank).
  Future<List<Map<String, dynamic>>> fetchActions({String? status}) async =>
      ((await _getJson('/actions${status == null ? '' : '?status=$status'}') as Map<String, dynamic>)['actions'] as List)
          .cast<Map<String, dynamic>>();

  Future<Map<String, dynamic>> requestAction(Map<String, dynamic> body) async =>
      await _send('POST', '/actions', body: body, okStatus: 201) as Map<String, dynamic>;

  /// [step]: approve, reject (needs a note) or bank-decision (decision, note).
  Future<Map<String, dynamic>> actionStep(int id, String step, [Map<String, dynamic> body = const {}]) async =>
      await _send('POST', '/actions/$id/$step', body: body) as Map<String, dynamic>;

  // ── Me ──
  /// The signed-in person as the API knows them: role, organisation, active. Role is null until an Admin gives one.
  Future<Map<String, dynamic>> fetchMe() async => await _getJson('/me') as Map<String, dynamic>;

  /// Cases by status, recently viewed accounts, reports shared and recent sign-ins.
  Future<Map<String, dynamic>> fetchMySummary() async => await _getJson('/me/summary') as Map<String, dynamic>;

  /// One page of the investigator's own activity, newest first: {entries, total}.
  Future<Map<String, dynamic>> fetchActivity({int offset = 0, int limit = 30}) async =>
      await _getJson('/me/activity?limit=$limit&offset=$offset') as Map<String, dynamic>;

  /// The UPI IDs this person checked most recently, newest first, from the server's audit log (the web app shows the same list).
  Future<List<String>> fetchRecentChecks() async =>
      ((await _getJson('/me/recent-checks') as Map<String, dynamic>)['checks'] as List).cast<String>();

  // ── Model ──
  /// The live model, its test results and the models it was compared with.
  Future<Map<String, dynamic>> fetchModelMetrics() async => await _getJson('/model/metrics') as Map<String, dynamic>;

  // ── Simulator (investigator, supervisor, admin) ──
  Future<void> startSimulation({bool ring = false}) async =>
      await _send('POST', '/simulate/start', body: ring ? {'scenario': 'ring'} : {});

  Future<void> stopSimulation() async => await _send('POST', '/simulate/stop', body: {});

  // ── Admin ──
  Future<List<Map<String, dynamic>>> fetchAdminUsers() async =>
      ((await _getJson('/admin/users') as Map<String, dynamic>)['users'] as List).cast<Map<String, dynamic>>();

  Future<List<Map<String, dynamic>>> fetchOrganizations() async =>
      ((await _getJson('/admin/organizations') as Map<String, dynamic>)['organizations'] as List).cast<Map<String, dynamic>>();

  /// Changes a person's role, organisation or active state; returns the saved user.
  Future<Map<String, dynamic>> changeUser(int id, Map<String, dynamic> change) async =>
      await _send('PATCH', '/admin/users/$id', body: change) as Map<String, dynamic>;

  Future<void> createOrganization(String name, String type, List<String> upiHandles) async => await _send(
      'POST', '/admin/organizations', body: {'name': name, 'type': type, 'upiHandles': upiHandles}, okStatus: 201);

  /// Records an event only the app sees (sign_in, share_report). Never throws:
  /// a missing log entry must not block the investigator.
  Future<void> logActivity(String action, {String? target}) async {
    try {
      await _send('POST', '/me/activity',
          body: {'action': action, 'target': ?target, 'device': 'Android app'}, okStatus: 201);
    } catch (_) {}
  }
}
