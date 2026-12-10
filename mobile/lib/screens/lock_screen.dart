import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

import '../services/security.dart';
import '../widgets/auth_ui.dart';
import '../widgets/test_ids.dart';

/// Wraps every screen (via MaterialApp.builder). Records touches for the
/// inactivity sign-out and covers the app with [LockScreen] while locked.
class SecurityGate extends StatelessWidget {
  const SecurityGate({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final security = AppSecurity.instance;
    return Listener(
      onPointerDown: (_) => security.touched(),
      child: ListenableBuilder(
        listenable: security,
        builder: (context, _) => Stack(
          children: [
            // Kept alive underneath so the investigator returns to where they were,
            // but hidden from touch and screen readers while locked.
            ExcludeSemantics(
              excluding: security.locked,
              child: IgnorePointer(ignoring: security.locked, child: child),
            ),
            if (security.locked) const Positioned.fill(child: LockScreen()),
          ],
        ),
      ),
    );
  }
}

class LockScreen extends StatefulWidget {
  const LockScreen({super.key});

  @override
  State<LockScreen> createState() => _LockScreenState();
}

class _LockScreenState extends State<LockScreen> {
  bool _busy = false;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    // Ask straight away; the button is there if they dismiss the prompt.
    WidgetsBinding.instance.addPostFrameCallback((_) => _unlock());
  }

  Future<void> _unlock() async {
    if (_busy || !mounted) return;
    setState(() => _busy = true);
    final ok = await AppSecurity.instance.unlock();
    if (mounted && !ok) {
      setState(() {
        _busy = false;
        _failed = true;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = FirebaseAuth.instance.currentUser;
    final who = (user?.displayName?.trim().isNotEmpty ?? false) ? user!.displayName!.trim() : user?.email;
    final bottom = MediaQuery.paddingOf(context).bottom;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Material(
        color: AuthColors.ink,
        child: Padding(
          padding: EdgeInsets.fromLTRB(28, 0, 28, 24 + bottom),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Spacer(flex: 3),
              Container(
                width: 64,
                height: 64,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: const Icon(Icons.lock_outline, color: Colors.white, size: 30),
              ),
              const SizedBox(height: 24),
              testId('lock_screen_title', Text(
                'MuleGraph is locked',
                style: GoogleFonts.spaceGrotesk(fontSize: 28, fontWeight: FontWeight.w600, color: Colors.white),
              )),
              const SizedBox(height: 8),
              testId('lock_screen_message', Text(
                _failed
                    ? 'Unlock didn\'t go through. Try again with your face, fingerprint or phone PIN.'
                    : 'Use your face, fingerprint or phone PIN to continue.',
                style: GoogleFonts.hankenGrotesk(
                  fontSize: 16,
                  height: 1.4,
                  color: Colors.white.withValues(alpha: 0.72),
                ),
              )),
              if (who != null) ...[
                const SizedBox(height: 20),
                testId('lock_screen_signed_in_as', Text(
                  'Signed in as $who',
                  style: GoogleFonts.hankenGrotesk(fontSize: 14, color: Colors.white.withValues(alpha: 0.56)),
                )),
              ],
              const Spacer(flex: 4),
              AuthPrimaryButton(
                  label: 'Unlock',
                  semanticsId: 'lock_screen_unlock',
                  inverted: true,
                  isLoading: _busy,
                  onPressed: _unlock),
              const SizedBox(height: 8),
              testId('lock_screen_sign_out', TextButton(
                onPressed: _busy ? null : () => AppSecurity.instance.signOutAndShowLogin(),
                style: TextButton.styleFrom(foregroundColor: Colors.white, minimumSize: const Size.fromHeight(48)),
                child: Text(
                  'Sign out instead',
                  style: GoogleFonts.hankenGrotesk(fontSize: 15, fontWeight: FontWeight.w600),
                ),
              )),
            ],
          ),
        ),
      ),
    );
  }
}
