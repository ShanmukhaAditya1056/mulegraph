import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_fonts/google_fonts.dart';
import '../widgets/auth_ui.dart';
import 'login_screen.dart';
import 'main_screen.dart';
import 'verify_email_screen.dart';
import '../services/api_service.dart';
import '../widgets/test_ids.dart';

class CreateAccountScreen extends StatefulWidget {
  const CreateAccountScreen({super.key});

  @override
  State<CreateAccountScreen> createState() => _CreateAccountScreenState();
}

class _CreateAccountScreenState extends State<CreateAccountScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _isLoading = false;
  bool _isGoogleLoading = false;
  bool _obscurePassword = true;
  bool _isCustomer = false; // a bank customer, not staff
  String? _authError;

  @override
  void dispose() {
    _nameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _handleGoogle() async {
    setState(() {
      _authError = null;
      _isGoogleLoading = true;
    });
    final error = await signInWithGoogle();
    if (!mounted) return;
    if (error == null) {
      Navigator.pushAndRemoveUntil(
          context, MaterialPageRoute(builder: (context) => const MainScreen()), (route) => false);
      return;
    }
    setState(() {
      _isGoogleLoading = false;
      if (error.isNotEmpty) _authError = error;
    });
  }

  Future<void> _handleRegister() async {
    setState(() => _authError = null);
    if (!_formKey.currentState!.validate()) return;

    setState(() => _isLoading = true);
    try {
      final cred = await FirebaseAuth.instance.createUserWithEmailAndPassword(
        email: _emailController.text.trim(),
        password: _passwordController.text,
      );
      await cred.user?.updateDisplayName(_nameController.text.trim());
      await cred.user?.sendEmailVerification();
      // The customer record is made now, so the person is a customer from their first sign-in.
      if (_isCustomer) {
        try {
          await ApiService().registerCustomer(_nameController.text.trim());
        } catch (_) {} // the app tries again after sign-in
      }

      if (!mounted) return;
      Navigator.pushAndRemoveUntil(
        context,
        MaterialPageRoute(builder: (context) => const VerifyEmailScreen(justSent: true)),
        (route) => false,
      );
    } on FirebaseAuthException catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _authError = switch (e.code) {
          'email-already-in-use' => 'An account with this email already exists. Sign in instead.',
          'invalid-email' => 'That email address isn\'t valid. Check it and try again.',
          'weak-password' => 'Choose a longer password, at least 6 characters.',
          'network-request-failed' => 'No connection. Check your network and try again.',
          _ => e.message ?? 'Couldn\'t create the account. Try again.',
        };
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuthPage(
      title: 'Create an account',
      subtitle: 'Set up your analyst sign-in for MuleGraph.',
      onBack: Navigator.canPop(context) ? () => Navigator.pop(context) : null,
      backId: 'create_account_back',
      form: _buildForm(),
    );
  }

  Widget _buildForm() {
    return AutofillGroup(
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const AuthFieldLabel('Full name'),
            testId('create_account_name', TextFormField(
              controller: _nameController,
              textCapitalization: TextCapitalization.words,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.name],
              style: authFieldText,
              decoration: authFieldDecoration(icon: Icons.person_outline),
              validator: (v) => (v == null || v.trim().isEmpty) ? 'Enter your name.' : null,
            )),
            const SizedBox(height: 14),
            const AuthFieldLabel('Work email'),
            testId('create_account_email', TextFormField(
              controller: _emailController,
              keyboardType: TextInputType.emailAddress,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.email],
              autocorrect: false,
              style: authFieldText,
              decoration: authFieldDecoration(hint: 'name@agency.gov.in', icon: Icons.mail_outline),
              validator: (v) {
                final value = v?.trim() ?? '';
                if (value.isEmpty) return 'Enter your email.';
                if (!value.contains('@')) return 'Enter a valid email address.';
                return null;
              },
            )),
            const SizedBox(height: 14),
            const AuthFieldLabel('Password'),
            testId('create_account_password', TextFormField(
              controller: _passwordController,
              obscureText: _obscurePassword,
              textInputAction: TextInputAction.done,
              autofillHints: const [AutofillHints.newPassword],
              onFieldSubmitted: (_) => _isLoading ? null : _handleRegister(),
              style: authFieldText,
              decoration: authFieldDecoration(
                helper: 'At least 6 characters.',
                icon: Icons.lock_outline,
                suffix: testId('create_account_password_toggle', IconButton(
                  tooltip: _obscurePassword ? 'Show password' : 'Hide password',
                  icon: Icon(
                    _obscurePassword ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                    color: AuthColors.slate,
                    size: 20,
                  ),
                  onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                )),
              ),
              validator: (v) {
                if (v == null || v.isEmpty) return 'Choose a password.';
                if (v.length < 6) return 'Use at least 6 characters.';
                return null;
              },
            )),
            const SizedBox(height: 6),
            testId('create_account_customer', SwitchListTile(
              contentPadding: EdgeInsets.zero,
              value: _isCustomer,
              onChanged: (v) => setState(() => _isCustomer = v),
              title: Text('I am a bank customer, not staff',
                  style: GoogleFonts.ibmPlexSans(fontSize: 14, color: AuthColors.ink)),
              subtitle: Text('Customers see their own simulated accounts and payments.',
                  style: GoogleFonts.ibmPlexSans(fontSize: 12, color: AuthColors.slate)),
            )),
            const SizedBox(height: 12),
            if (_authError != null) ...[
              AuthErrorBox(_authError!, semanticsId: 'create_account_error'),
              const SizedBox(height: 12),
            ],
            AuthPrimaryButton(
                label: 'Create account',
                semanticsId: 'create_account_submit',
                onPressed: _isGoogleLoading ? null : _handleRegister,
                isLoading: _isLoading),
            GoogleSignInSection(
                semanticsId: 'create_account_google',
                onPressed: _isLoading ? null : _handleGoogle,
                isLoading: _isGoogleLoading),
            const SizedBox(height: 8),
            Center(
              child: Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text('Already have an account?',
                      style: GoogleFonts.ibmPlexSans(fontSize: 14, color: AuthColors.slate)),
                  testId('create_account_sign_in', TextButton(
                    onPressed: () => Navigator.pushReplacement(
                      context,
                      MaterialPageRoute(builder: (context) => const LoginScreen()),
                    ),
                    style: TextButton.styleFrom(foregroundColor: AuthColors.ink),
                    child: Text('Sign in', style: GoogleFonts.ibmPlexSans(fontSize: 14, fontWeight: FontWeight.w600)),
                  )),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
