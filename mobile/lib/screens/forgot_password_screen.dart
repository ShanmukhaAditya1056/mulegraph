import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../widgets/auth_ui.dart';
import '../widgets/test_ids.dart';

/// Sends a Firebase password reset link. Same one-page layout as sign-in.
class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key, this.initialEmail = ''});

  /// Whatever was typed on the sign-in screen, so it isn't typed twice.
  final String initialEmail;

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  late final _email = TextEditingController(text: widget.initialEmail.trim());
  bool _sending = false;
  String? _error;
  String? _sentTo;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    FocusScope.of(context).unfocus();
    if (!_formKey.currentState!.validate()) return;
    final email = _email.text.trim();
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      await FirebaseAuth.instance.sendPasswordResetEmail(email: email);
      if (mounted) setState(() => _sentTo = email);
    } on FirebaseAuthException catch (e) {
      if (!mounted) return;
      setState(() => _error = switch (e.code) {
            'invalid-email' => 'That email address is not valid.',
            'network-request-failed' => 'No connection. Check your network and try again.',
            'too-many-requests' => 'Too many attempts. Wait a few minutes and try again.',
            _ => e.message ?? "Couldn't send the link. Try again.",
          });
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuthPage(
      title: 'MuleGraph',
      subtitle: 'Trace money mule networks in UPI payments.',
      onBack: () => Navigator.pop(context),
      backId: 'forgot_password_back',
      form: _sentTo == null ? _buildForm() : _buildSent(_sentTo!),
    );
  }

  Widget _buildForm() {
    return Form(
      key: _formKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Reset your password',
              style: GoogleFonts.schibstedGrotesk(fontSize: 22, fontWeight: FontWeight.w600, color: AuthColors.ink)),
          const SizedBox(height: 2),
          Text("We'll email you a link to choose a new one.",
              style: GoogleFonts.ibmPlexSans(fontSize: 14, color: AuthColors.slate)),
          const SizedBox(height: 18),
          const AuthFieldLabel('Email'),
          testId('forgot_password_email', TextFormField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.send,
            autofillHints: const [AutofillHints.email],
            autocorrect: false,
            style: authFieldText,
            onFieldSubmitted: (_) => _send(),
            decoration: authFieldDecoration(hint: 'name@agency.gov.in', icon: Icons.mail_outline),
            validator: (v) {
              final value = v?.trim() ?? '';
              if (value.isEmpty) return 'Enter your email.';
              if (!value.contains('@')) return 'Enter a full email address.';
              return null;
            },
          )),
          if (_error != null) ...[const SizedBox(height: 12), AuthErrorBox(_error!, semanticsId: 'forgot_password_error')],
          const SizedBox(height: 20),
          AuthPrimaryButton(
              label: 'Send reset link', semanticsId: 'forgot_password_send', onPressed: _send, isLoading: _sending),
        ],
      ),
    );
  }

  Widget _buildSent(String email) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        testId('forgot_password_success_title', Text('Check your email',
            style: GoogleFonts.schibstedGrotesk(fontSize: 22, fontWeight: FontWeight.w600, color: AuthColors.ink))),
        const SizedBox(height: 6),
        testId('forgot_password_success_body', Text(
          'If $email has a MuleGraph account, a reset link is on its way. '
          'Open it, choose a new password, then sign in.',
          style: GoogleFonts.ibmPlexSans(fontSize: 15, color: AuthColors.slate, height: 1.4),
        )),
        const SizedBox(height: 20),
        AuthPrimaryButton(
            label: 'Back to sign in',
            semanticsId: 'forgot_password_back_to_sign_in',
            onPressed: () => Navigator.pop(context)),
      ],
    );
  }
}
