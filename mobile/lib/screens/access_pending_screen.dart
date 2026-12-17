import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

import '../services/access.dart';
import '../services/security.dart';
import '../theme.dart';
import '../widgets/auth_ui.dart';
import '../widgets/rosette.dart';
import '../widgets/test_ids.dart';

/// Shown instead of every signed-in screen to someone with no role, someone an Admin disabled, and
/// when the app couldn't ask the server about their access.
class AccessPendingScreen extends StatefulWidget {
  const AccessPendingScreen({super.key, required this.state, this.email});
  final AccessState state;

  /// Who is signed in, so they can tell whether it is the right account.
  final String? email;

  @override
  State<AccessPendingScreen> createState() => _AccessPendingScreenState();
}

class _AccessPendingScreenState extends State<AccessPendingScreen> {
  bool _checking = false;
  bool _checked = false;

  static const _copy = {
    AccessState.waiting: (
      'Waiting for an Admin',
      'Your account is ready, but an Admin has to give you a role before you can see any payments or '
          'cases. Ask them to open the Admin page on the web and find your email address.',
    ),
    AccessState.disabled: (
      'Your account is disabled',
      'An Admin has turned off your access to MuleGraph. Contact them if you think this is a mistake.',
    ),
    AccessState.failed: (
      "We couldn't check your access",
      "MuleGraph didn't answer. Check that your phone can reach the server, then try again.",
    ),
  };

  Future<void> _check() async {
    setState(() => _checking = true);
    await MyAccess.instance.load(); // with a role, MainScreen replaces this page
    if (!mounted) return;
    setState(() {
      _checking = false;
      _checked = true;
    });
  }

  @override
  Widget build(BuildContext context) {
    final (title, body) = _copy[widget.state] ?? _copy[AccessState.failed]!;
    final email = widget.email;
    final muted = Colors.white.withValues(alpha: 0.72);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: AuthColors.ink,
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 32, 24, 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Rosette(size: 72, color: AppTheme.threadOnInk, bands: 3),
                const SizedBox(height: 32),
                testId('access_title', Text(title, style: authDisplay(28, Colors.white))),
                const SizedBox(height: 12),
                Text(body, style: GoogleFonts.ibmPlexSans(fontSize: 16, height: 1.45, color: muted)),
                if (email != null) ...[
                  const SizedBox(height: 20),
                  testId('access_email', Text(
                    'Signed in as $email',
                    style: GoogleFonts.ibmPlexSans(fontSize: 14, color: Colors.white.withValues(alpha: 0.56)),
                  )),
                ],
                if (_checked && !_checking) ...[
                  const SizedBox(height: 20),
                  testId('access_message', Text(
                    'Nothing has changed yet.',
                    style: GoogleFonts.ibmPlexSans(fontSize: 14, fontWeight: FontWeight.w600, color: Colors.white),
                  )),
                ],
                const Spacer(),
                AuthPrimaryButton(
                  label: 'Check again',
                  semanticsId: 'access_check',
                  inverted: true,
                  isLoading: _checking,
                  onPressed: _check,
                ),
                const SizedBox(height: 8),
                testId('access_sign_out', TextButton(
                  onPressed: _checking ? null : () => AppSecurity.instance.signOutAndShowLogin(),
                  style: TextButton.styleFrom(foregroundColor: Colors.white, minimumSize: const Size.fromHeight(48)),
                  child: Text('Sign out and switch account',
                      style: GoogleFonts.ibmPlexSans(fontSize: 15, fontWeight: FontWeight.w600)),
                )),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
