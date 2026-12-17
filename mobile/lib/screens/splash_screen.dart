import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_fonts/google_fonts.dart';
import '../theme.dart';
import '../widgets/auth_ui.dart' show authDisplay;
import '../widgets/rosette.dart';
import 'main_screen.dart';
import 'onboarding_screen.dart';
import 'verify_email_screen.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> with SingleTickerProviderStateMixin {
  late AnimationController _controller;
  late Animation<double> _fadeAnimation;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 2),
    );
    _fadeAnimation = Tween<double>(begin: 0.0, end: 1.0).animate(CurvedAnimation(
      parent: _controller,
      curve: Curves.easeIn,
    ));

    _controller.forward();
    
    Future.delayed(const Duration(seconds: 3), () {
      if (mounted) {
        // Already signed in (same account as on the web): go straight to the dashboard.
        // An unverified email/password account waits on the verify screen.
        final user = FirebaseAuth.instance.currentUser;
        final Widget next = user == null
            ? const OnboardingScreen()
            : (user.emailVerified ? const MainScreen() : const VerifyEmailScreen());
        Navigator.pushReplacement(context, MaterialPageRoute(builder: (context) => next));
      }
    });
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppTheme.primary,
      body: Center(
        child: FadeTransition(
          opacity: _fadeAnimation,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Rosette(size: 120, color: AppTheme.threadOnInk, bands: 4),
              const SizedBox(height: 32),
              Text('MuleGraph', style: authDisplay(34, Colors.white)),
              const SizedBox(height: 10),
              Text(
                'Follow the money through UPI accounts',
                style: GoogleFonts.ibmPlexSans(fontSize: 14, color: Colors.white.withValues(alpha: 0.66)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
