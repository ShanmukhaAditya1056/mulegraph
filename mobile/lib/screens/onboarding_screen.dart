import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import '../widgets/auth_ui.dart';
import 'login_screen.dart';
import 'create_account_screen.dart';
import '../widgets/test_ids.dart';

class OnboardingScreen extends StatelessWidget {
  const OnboardingScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final muted = Colors.white.withValues(alpha: 0.72);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: AuthColors.ink,
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Expanded(child: Center(child: AspectRatio(aspectRatio: 1.4, child: MoneyFlowGraph()))),
                const SizedBox(height: 16),
                Row(
                  children: [
                    Container(
                      width: 10,
                      height: 10,
                      decoration: const BoxDecoration(color: AuthColors.sealOnInk, shape: BoxShape.circle),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'Collects from five accounts, pays out to one.',
                        style: GoogleFonts.ibmPlexSans(fontSize: 14, color: muted),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 32),
                Text('MuleGraph', style: authDisplay(40, Colors.white)),
                const SizedBox(height: 12),
                Text(
                  'See how money moves between UPI accounts and find the ones that collect it and cash it out.',
                  style: GoogleFonts.ibmPlexSans(fontSize: 17, height: 1.45, color: muted),
                ),
                const SizedBox(height: 40),
                AuthPrimaryButton(
                  label: 'Sign in',
                  inverted: true,
                  semanticsId: 'onboarding_sign_in',
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (context) => const LoginScreen()),
                  ),
                ),
                const SizedBox(height: 12),
                testId('onboarding_create_account', SizedBox(
                  width: double.infinity,
                  height: 52,
                  child: OutlinedButton(
                    onPressed: () => Navigator.push(
                      context,
                      MaterialPageRoute(builder: (context) => const CreateAccountScreen()),
                    ),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: Colors.white,
                      side: BorderSide(color: Colors.white.withValues(alpha: 0.35)),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                    ),
                    child: Text('Create an account',
                        style: GoogleFonts.schibstedGrotesk(fontSize: 16, fontWeight: FontWeight.w600)),
                  ),
                )),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
