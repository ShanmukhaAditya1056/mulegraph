import 'package:flutter/material.dart';
import '../services/access.dart';
import '../services/api_service.dart';
import '../widgets/auth_ui.dart' show authFieldDecoration, authFieldText;
import '../widgets/mg_ui.dart';

/// Who may use MuleGraph and what they may do, as on the web app's Admin page. Admins only; the API checks it again.
class AdminScreen extends StatefulWidget {
  const AdminScreen({super.key});

  @override
  State<AdminScreen> createState() => _AdminScreenState();
}

class _AdminScreenState extends State<AdminScreen> {
  final _api = ApiService();
  List<Map<String, dynamic>>? _users;
  List<Map<String, dynamic>> _orgs = [];
  Object? _error;
  int? _saving;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final results = await Future.wait([_api.fetchAdminUsers(), _api.fetchOrganizations()]);
      if (!mounted) return;
      setState(() {
        _users = results[0];
        _orgs = results[1];
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  void _toast(String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  Future<void> _change(Map<String, dynamic> user, Map<String, dynamic> change) async {
    setState(() => _saving = user['id'] as int);
    try {
      final saved = await _api.changeUser(user['id'] as int, change);
      if (!mounted) return;
      setState(() => _users = [for (final u in _users!) u['id'] == saved['id'] ? saved : u]);
    } catch (e) {
      if (mounted) _toast(apiErrorText(e));
    }
    if (mounted) setState(() => _saving = null);
  }

  // Everyone with a role needs an organisation; someone new starts in the default one.
  Future<void> _setRole(Map<String, dynamic> user, String? role) {
    final defaultOrg = _orgs.firstWhere((o) => o['isDefault'] == true, orElse: () => <String, dynamic>{})['id'];
    return _change(user, {'role': role, 'orgId': user['orgId'] ?? defaultOrg});
  }

  Future<void> _pickRole(Map<String, dynamic> user) async {
    final picked = await showModalBottomSheet<String>(
      context: context,
      builder: (_) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          for (final entry in roleNames.entries)
            ListTile(title: Text(entry.value), selected: user['role'] == entry.key, onTap: () => Navigator.pop(context, entry.key)),
          if (user['role'] != null) ListTile(title: const Text('No role'), onTap: () => Navigator.pop(context, '')),
        ]),
      ),
    );
    if (picked == null) return;
    await _setRole(user, picked.isEmpty ? null : picked);
  }

  Future<void> _pickOrg(Map<String, dynamic> user) async {
    final picked = await showModalBottomSheet<int>(
      context: context,
      builder: (_) => SafeArea(
        child: ListView(shrinkWrap: true, children: [
          for (final o in _orgs)
            ListTile(title: Text(o['name'].toString()), selected: user['orgId'] == o['id'], onTap: () => Navigator.pop(context, o['id'] as int)),
        ]),
      ),
    );
    if (picked != null) await _change(user, {'orgId': picked});
  }

  Future<void> _newOrg() async {
    final name = TextEditingController();
    final handles = TextEditingController();
    var type = 'bank';
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: const Text('New organisation'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: name, style: authFieldText, decoration: authFieldDecoration(hint: 'Name')),
            const SizedBox(height: 12),
            TextField(controller: handles, style: authFieldText, decoration: authFieldDecoration(hint: 'UPI handles, such as okaxis')),
            const SizedBox(height: 12),
            MgSegmented<String>(options: const [('bank', 'Bank'), ('agency', 'Agency')], selected: type, onChanged: (v) => setLocal(() => type = v)),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
            TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Create')),
          ],
        ),
      ),
    );
    if (ok != true) return;
    try {
      await _api.createOrganization(name.text.trim(), type, handles.text.split(RegExp(r'[\s,]+')).where((h) => h.isNotEmpty).toList());
      await _load();
    } catch (e) {
      if (mounted) _toast(apiErrorText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final users = _users;
    return MgPage(
      title: 'Users and roles',
      titleId: 'admin_title',
      backId: 'admin_back',
      subtitle: 'Who may use MuleGraph, and whose accounts they see. Every change is recorded.',
      onRefresh: _load,
      body: users == null
          ? (_error != null ? MgMessage.error(_error!, onRetry: _load, semanticsId: 'admin_error') : const MgSkeleton(rows: 4))
          : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const MgSectionTitle('Users', 'People waiting for a role come first'),
              MgPanel(children: [for (final u in users) _userRow(u)]),
              const SizedBox(height: 28),
              const MgSectionTitle('Organisations'),
              MgPanel(children: [
                for (final o in _orgs)
                  MgFactRow(
                    o['name'].toString(),
                    '${o['type']}, ${o['accounts']} accounts, ${o['users']} users${(o['upiHandles'] as List).isEmpty ? '' : '\n@${(o['upiHandles'] as List).join(', @')}'}',
                  ),
              ]),
              const SizedBox(height: 12),
              MgButton(label: 'New organisation', semanticsId: 'admin_new_org', icon: Icons.add, secondary: true, onPressed: _newOrg),
            ]),
    );
  }

  Widget _userRow(Map<String, dynamic> u) {
    final me = u['email'] == MyAccess.instance.profile?.email;
    final busy = _saving == u['id'];
    final role = u['role'] as String?;
    final active = u['active'] == true;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 8, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(u['name'].toString(), style: mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600))),
          if (role == null && active) const MgPill('Waiting'),
          if (!active) const MgPill('Disabled'),
        ]),
        Text(u['email'].toString(), style: mgBody(13)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, children: [
          ActionChip(label: Text(roleNames[role] ?? 'Choose role'), onPressed: me || busy ? null : () => _pickRole(u)),
          ActionChip(label: Text(u['orgName']?.toString() ?? 'Organisation'), onPressed: busy ? null : () => _pickOrg(u)),
          FilterChip(label: const Text('Active'), selected: active, onSelected: me || busy ? null : (v) => _change(u, {'active': v})),
        ]),
      ]),
    );
  }
}
