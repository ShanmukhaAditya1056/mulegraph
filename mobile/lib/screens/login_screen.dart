import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/api_service.dart';
import '../services/security.dart';
import '../widgets/auth_ui.dart';
import 'main_screen.dart';
import 'forgot_password_screen.dart';
import 'create_account_screen.dart';
import 'verify_email_screen.dart';
import '../widgets/test_ids.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _isLoading = false;
  bool _isGoogleLoading = false;
  bool _obscurePassword = true;
  String? _authError;

  @override
  void initState() {
    super.initState();
    // Why the app signed them out (e.g. inactivity), shown once.
    _authError = AppSecurity.instance.signOutNotice;
    AppSecurity.instance.signOutNotice = null;
  }

  @override
  void dispose() {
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
      Navigator.pushAndRemoveUntil(context, MaterialPageRoute(builder: (context) => const MainScreen()), (_) => false);
      return;
    }
    setState(() {
      _isGoogleLoading = false;
      if (error.isNotEmpty) _authError = error;
    });
  }

  Future<void> _handleLogin() async {
    setState(() => _authError = null);
    if (!_formKey.currentState!.validate()) return;

    setState(() => _isLoading = true);
    try {
      final cred = await FirebaseAuth.instance.signInWithEmailAndPassword(
        email: _emailController.text.trim(),
        password: _passwordController.text,
      );
      if (!mounted) return;
      final verified = cred.user?.emailVerified ?? false;
      if (verified) ApiService().logActivity('sign_in');
      Navigator.pushAndRemoveUntil(
        context,
        MaterialPageRoute(builder: (context) => verified ? const MainScreen() : const VerifyEmailScreen()),
        (_) => false,
      );
    } on FirebaseAuthException catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _authError = switch (e.code) {
          'invalid-credential' || 'wrong-password' || 'user-not-found' =>
            'That email and password don\'t match. Check them and try again.',
          'too-many-requests' => 'Too many attempts. Wait a few minutes, then try again.',
          'network-request-failed' => 'No connection. Check your network and try again.',
          _ => e.message ?? 'Sign-in failed. Try again.',
        };
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuthPage(
      title: 'MuleGraph',
      subtitle: 'Trace money mule networks in UPI payments.',
      onBack: Navigator.canPop(context) ? () => Navigator.pop(context) : null,
      backId: 'login_back',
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
            Text(
              'Sign in',
              style: GoogleFonts.schibstedGrotesk(fontSize: 22, fontWeight: FontWeight.w600, color: AuthColors.ink),
            ),
            const SizedBox(height: 2),
            Text(
              'Use your analyst email and password.',
              style: GoogleFonts.ibmPlexSans(fontSize: 14, color: AuthColors.slate),
            ),
            const SizedBox(height: 18),
            const AuthFieldLabel('Email'),
            testId('login_email', TextFormField(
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
            AuthFieldLabel(
              'Password',
              trailing: AuthTextLink(
                'Forgot password?',
                semanticsId: 'login_forgot_password',
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute(builder: (context) => ForgotPasswordScreen(initialEmail: _emailController.text)),
                ),
              ),
            ),
            testId('login_password', TextFormField(
              controller: _passwordController,
              obscureText: _obscurePassword,
              textInputAction: TextInputAction.done,
              autofillHints: const [AutofillHints.password],
              onFieldSubmitted: (_) => _isLoading ? null : _handleLogin(),
              style: authFieldText,
              decoration: authFieldDecoration(
                icon: Icons.lock_outline,
                suffix: testId('login_password_toggle', IconButton(
                  tooltip: _obscurePassword ? 'Show password' : 'Hide password',
                  icon: Icon(
                    _obscurePassword ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                    color: AuthColors.slate,
                    size: 20,
                  ),
                  onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                )),
              ),
              validator: (v) => (v == null || v.isEmpty) ? 'Enter your password.' : null,
            )),
            const SizedBox(height: 18),
            if (_authError != null) ...[
              AuthErrorBox(_authError!, semanticsId: 'login_error'),
              const SizedBox(height: 12),
            ],
            AuthPrimaryButton(
                label: 'Sign in',
                semanticsId: 'login_sign_in',
                onPressed: _isGoogleLoading ? null : _handleLogin,
                isLoading: _isLoading),
            GoogleSignInSection(
                semanticsId: 'login_google',
                onPressed: _isLoading ? null : _handleGoogle,
                isLoading: _isGoogleLoading),
            const SizedBox(height: 8),
            Center(
              child: Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text('New analyst?', style: GoogleFonts.ibmPlexSans(fontSize: 14, color: AuthColors.slate)),
                  testId('login_create_account', TextButton(
                    onPressed: () => Navigator.pushReplacement(
                      context,
                      MaterialPageRoute(builder: (context) => const CreateAccountScreen()),
                    ),
                    style: TextButton.styleFrom(foregroundColor: AuthColors.ink),
                    child: Text('Create an account',
                        style: GoogleFonts.ibmPlexSans(fontSize: 14, fontWeight: FontWeight.w600)),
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
