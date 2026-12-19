import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

/// The signed-in role's user manual, bundled with the app so it opens without the server.
/// scripts/build_user_manual.py writes the pages; the web apps serve the same ones.
class UserManualScreen extends StatefulWidget {
  const UserManualScreen({super.key, required this.role});
  final String role; // a staff role, or 'customer'

  @override
  State<UserManualScreen> createState() => _UserManualScreenState();
}

class _UserManualScreenState extends State<UserManualScreen> {
  late final WebViewController _web = WebViewController()..loadFlutterAsset('assets/manual/${widget.role}.html');

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('User manual')),
        body: SafeArea(child: WebViewWidget(controller: _web)),
      );
}
