import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../services/api_service.dart';
import '../services/security.dart';
import '../widgets/auth_ui.dart';
import 'main_screen.dart';
import '../widgets/test_ids.dart';

/// Shown to email-and-password accounts until the address is verified.
/// The server refuses unverified accounts, so there's nothing to do until then.
class VerifyEmailScreen extends StatefulWidget {
  const VerifyEmailScreen({super.key, this.justSent = false});

  /// True right after sign-up, when the first link has already been sent.
  final bool justSent;

  @override
  State<VerifyEmailScreen> createState() => _VerifyEmailScreenState();
}

class _VerifyEmailScreenState extends State<VerifyEmailScreen> {
  bool _checking = false;
  bool _sending = false;
  String? _error;
  String? _note;

  @override
  void initState() {
    super.initState();
    if (widget.justSent) _note = 'We sent a verification link. It can take a minute to arrive.';
  }

  Future<void> _check() async {
    setState(() {
      _checking = true;
      _error = null;
    });
    try {
      final user = FirebaseAuth.instance.currentUser;
      await user?.reload();
      final fresh = FirebaseAuth.instance.currentUser;
      if (fresh != null && fresh.emailVerified) {
        // The ID token still says "unverified" until it is refreshed.
        await fresh.getIdToken(true);
        ApiService().logActivity('sign_in');
        if (!mounted) return;
        Navigator.pushAndRemoveUntil(context, MaterialPageRoute(builder: (_) => const MainScreen()), (_) => false);
        return;
      }
      if (mounted) {
        setState(() => _error = 'This address isn\'t verified yet. Open the link in the email, then try again.');
      }
    } on FirebaseAuthException catch (e) {
      if (mounted) setState(() => _error = e.message ?? 'Couldn\'t check. Try again.');
    }
    if (mounted) setState(() => _checking = false);
  }

  Future<void> _resend() async {
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      await FirebaseAuth.instance.currentUser?.sendEmailVerification();
      if (mounted) setState(() => _note = 'We sent a new link. Check your inbox and spam folder.');
    } on FirebaseAuthException catch (e) {
      if (mounted) {
        setState(
          () => _error = e.code == 'too-many-requests'
              ? 'Too many links sent. Wait a few minutes, then try again.'
              : (e.message ?? 'Couldn\'t send the link. Try again.'),
        );
      }
    }
    if (mounted) setState(() => _sending = false);
  }

  @override
  Widget build(BuildContext context) {
    final email = FirebaseAuth.instance.currentUser?.email ?? 'your email';
    return AuthPage(
      title: 'Verify your email',
      subtitle: 'MuleGraph holds payment data, so every account needs a confirmed address.',
      form: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Check your inbox',
            style: GoogleFonts.spaceGrotesk(fontSize: 22, fontWeight: FontWeight.w600, color: AuthColors.ink),
          ),
          const SizedBox(height: 6),
          testId('verify_email_message', Text.rich(
            TextSpan(
              children: [
                const TextSpan(text: 'Open the link we sent to '),
                TextSpan(
                  text: email,
                  style: const TextStyle(fontWeight: FontWeight.w700, color: AuthColors.ink),
                ),
                const TextSpan(text: ', then come back here.'),
              ],
            ),
            style: GoogleFonts.hankenGrotesk(fontSize: 15, height: 1.4, color: AuthColors.slate),
          )),
          if (_note != null) ...[
            const SizedBox(height: 10),
            testId('verify_email_note', Text(_note!, style: GoogleFonts.hankenGrotesk(fontSize: 14, color: AuthColors.slate))),
          ],
          const SizedBox(height: 18),
          if (_error != null) ...[AuthErrorBox(_error!, semanticsId: 'verify_email_error'), const SizedBox(height: 12)],
          AuthPrimaryButton(
              label: 'I\'ve verified it',
              semanticsId: 'verify_email_verified',
              isLoading: _checking,
              onPressed: _sending ? null : _check),
          const SizedBox(height: 4),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              testId('verify_email_resend', TextButton(
                onPressed: _sending || _checking ? null : _resend,
                style: TextButton.styleFrom(foregroundColor: AuthColors.ink),
                child: Text(
                  _sending ? 'Sending…' : 'Send the link again',
                  style: GoogleFonts.hankenGrotesk(fontSize: 14, fontWeight: FontWeight.w600),
                ),
              )),
              testId('verify_email_sign_out', TextButton(
                onPressed: () => AppSecurity.instance.signOutAndShowLogin(),
                style: TextButton.styleFrom(foregroundColor: AuthColors.slate),
                child: Text('Sign out', style: GoogleFonts.hankenGrotesk(fontSize: 14, fontWeight: FontWeight.w600)),
              )),
            ],
          ),
        ],
      ),
    );
  }
}
