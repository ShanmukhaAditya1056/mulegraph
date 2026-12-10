import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/api_service.dart';
import '../theme.dart';
import 'test_ids.dart';

/// Signs in with Google through Firebase's browser flow.
/// Returns null on success, '' if the user backed out, or an error message.
Future<String?> signInWithGoogle() async {
  try {
    await FirebaseAuth.instance.signInWithProvider(GoogleAuthProvider());
    ApiService().logActivity('sign_in');
    return null;
  } on FirebaseAuthException catch (e) {
    return switch (e.code) {
      'web-context-canceled' || 'canceled' || 'web-context-cancelled' => '',
      'account-exists-with-different-credential' =>
        'This email already has a password sign-in. Sign in with your password instead.',
      'network-request-failed' => 'No connection. Check your network and try again.',
      _ => e.message ?? 'Google sign-in failed. Try again.',
    };
  }
}

/// "or" divider followed by the Google button.
class GoogleSignInSection extends StatelessWidget {
  const GoogleSignInSection({super.key, required this.onPressed, this.isLoading = false, this.semanticsId});

  final VoidCallback? onPressed;
  final bool isLoading;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        const SizedBox(height: 12),
        Row(
          children: [
            const Expanded(child: Divider(color: AuthColors.line)),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Text('or', style: GoogleFonts.hankenGrotesk(fontSize: 14, color: AuthColors.slate)),
            ),
            const Expanded(child: Divider(color: AuthColors.line)),
          ],
        ),
        const SizedBox(height: 12),
        testId(semanticsId, SizedBox(
          width: double.infinity,
          height: 52,
          child: OutlinedButton(
            onPressed: isLoading ? null : onPressed,
            style: OutlinedButton.styleFrom(
              backgroundColor: Colors.white,
              foregroundColor: AuthColors.ink,
              side: const BorderSide(color: AuthColors.line),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: isLoading
                ? const SizedBox(
                    width: 20, height: 20, child: CircularProgressIndicator(color: AuthColors.ink, strokeWidth: 2))
                : Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const SizedBox(width: 20, height: 20, child: CustomPaint(painter: _GoogleGPainter())),
                      const SizedBox(width: 12),
                      Text('Continue with Google',
                          style: GoogleFonts.hankenGrotesk(fontSize: 16, fontWeight: FontWeight.w600)),
                    ],
                  ),
          ),
        )),
      ],
    );
  }
}

/// Four-colour Google "G".
class _GoogleGPainter extends CustomPainter {
  const _GoogleGPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width;
    final stroke = s * 0.2;
    final rect = Rect.fromLTWH(stroke / 2, stroke / 2, s - stroke, s - stroke);
    Paint arc(Color c) => Paint()
      ..color = c
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke;
    const deg = math.pi / 180;
    canvas.drawArc(rect, -40 * deg, -100 * deg, false, arc(const Color(0xFFEA4335))); // red, top
    canvas.drawArc(rect, -140 * deg, -90 * deg, false, arc(const Color(0xFFFBBC05))); // yellow, left
    canvas.drawArc(rect, 130 * deg, -95 * deg, false, arc(const Color(0xFF34A853))); // green, bottom
    canvas.drawArc(rect, 35 * deg, -35 * deg, false, arc(const Color(0xFF4285F4))); // blue, right
    canvas.drawRect(
      Rect.fromLTWH(s / 2, s / 2 - stroke / 2, s / 2, stroke),
      Paint()..color = const Color(0xFF4285F4),
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Shared look for onboarding, sign-in and registration.
class AuthColors {
  static const ink = AppTheme.primary; // #0F1E36
  static const paper = Color(0xFFF6F7FB);
  static const slate = AppTheme.textSecondary;
  static const line = Color(0xFFDCE3EE);
  static const signal = Color(0xFFF2A93B); // flagged account
}

/// One-page layout for sign-in and registration: the ink header takes whatever
/// height the form leaves free, so nothing scrolls. While the keyboard is open the
/// graph is hidden and the page may move up to keep the focused field visible.
class AuthPage extends StatelessWidget {
  const AuthPage({
    super.key,
    required this.title,
    required this.subtitle,
    required this.form,
    this.onBack,
    this.backId,
  });

  final String title;
  final String subtitle;
  final Widget form;
  final VoidCallback? onBack;
  final String? backId; // QA only

  @override
  Widget build(BuildContext context) {
    final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 0;
    final bottomInset = MediaQuery.paddingOf(context).bottom;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: AuthColors.ink,
        body: LayoutBuilder(
          builder: (context, box) => SingleChildScrollView(
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: box.maxHeight),
              child: IntrinsicHeight(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(
                      child: AuthHeader(title: title, subtitle: subtitle, onBack: onBack, backId: backId, showGraph: !keyboardOpen),
                    ),
                    // Paper sheet rising out of the ink header
                    Container(
                      padding: EdgeInsets.fromLTRB(24, 26, 24, 8 + bottomInset),
                      decoration: const BoxDecoration(
                        color: AuthColors.paper,
                        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
                      ),
                      child: Center(
                        child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 420), child: form),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Deep-ink header with the money-flow graph. The graph fills the header's spare height.
class AuthHeader extends StatelessWidget {
  const AuthHeader({
    super.key,
    required this.title,
    required this.subtitle,
    this.onBack,
    this.showGraph = true,
    this.backId,
  });

  final String title;
  final String subtitle;
  final VoidCallback? onBack;
  final bool showGraph;
  final String? backId; // QA only

  @override
  Widget build(BuildContext context) {
    final topInset = MediaQuery.of(context).padding.top;
    return Container(
      padding: EdgeInsets.fromLTRB(24, topInset + (onBack != null ? 0 : 16), 24, 26),
      color: AuthColors.ink,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (onBack != null)
            Transform.translate(
              offset: const Offset(-12, 0),
              child: testId(backId, IconButton(
                tooltip: 'Back',
                onPressed: onBack,
                icon: const Icon(Icons.arrow_back, color: Colors.white),
              )),
            ),
          if (showGraph)
            const Expanded(
              child: Padding(
                padding: EdgeInsets.only(bottom: 16),
                child: SizedBox(width: double.infinity, child: MoneyFlowGraph()),
              ),
            )
          else
            const Spacer(),
          Text(title, style: authDisplay(28, Colors.white)),
          const SizedBox(height: 4),
          Text(
            subtitle,
            style: GoogleFonts.hankenGrotesk(
              fontSize: 14,
              height: 1.4,
              color: Colors.white.withValues(alpha: 0.72),
            ),
          ),
        ],
      ),
    );
  }
}

TextStyle authDisplay(double size, Color color) => GoogleFonts.spaceGrotesk(
      fontSize: size,
      fontWeight: FontWeight.w700,
      letterSpacing: -size * 0.02,
      color: color,
      height: 1.1,
    );

TextStyle get authFieldText => GoogleFonts.hankenGrotesk(fontSize: 16, color: AppTheme.textPrimary);

class AuthFieldLabel extends StatelessWidget {
  const AuthFieldLabel(this.text, {super.key, this.trailing});
  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Row(
          children: [
            Expanded(
              child: Text(text,
                  style: GoogleFonts.hankenGrotesk(fontSize: 14, fontWeight: FontWeight.w600, color: AuthColors.ink)),
            ),
            ?trailing,
          ],
        ),
      );
}

/// Compact text link that doesn't add extra height to the row it sits in.
class AuthTextLink extends StatelessWidget {
  const AuthTextLink(this.label, {super.key, required this.onPressed, this.semanticsId});
  final String label;
  final VoidCallback onPressed;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) => testId(semanticsId, TextButton(
        onPressed: onPressed,
        style: TextButton.styleFrom(
          foregroundColor: AuthColors.ink,
          padding: const EdgeInsets.symmetric(horizontal: 6),
          minimumSize: const Size(0, 32),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        ),
        child: Text(label, style: GoogleFonts.hankenGrotesk(fontSize: 14, fontWeight: FontWeight.w600)),
      ));
}

InputDecoration authFieldDecoration({String? hint, String? helper, Widget? suffix, IconData? icon}) {
  OutlineInputBorder border(Color c, [double w = 1]) => OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: c, width: w),
      );
  return InputDecoration(
    hintText: hint,
    hintStyle: GoogleFonts.hankenGrotesk(fontSize: 16, color: AuthColors.slate.withValues(alpha: 0.6)),
    helperText: helper,
    helperStyle: GoogleFonts.hankenGrotesk(fontSize: 13, color: AuthColors.slate),
    suffixIcon: suffix,
    prefixIcon: icon == null ? null : Icon(icon, size: 20, color: AuthColors.slate.withValues(alpha: 0.7)),
    filled: true,
    fillColor: Colors.white,
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
    enabledBorder: border(AuthColors.line),
    focusedBorder: border(AuthColors.ink, 1.5),
    errorBorder: border(AppTheme.danger),
    focusedErrorBorder: border(AppTheme.danger, 1.5),
  );
}

class AuthErrorBox extends StatelessWidget {
  const AuthErrorBox(this.message, {super.key, this.semanticsId});
  final String message;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) => testId(semanticsId, Container(
        width: double.infinity,
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: AppTheme.dangerLight, borderRadius: BorderRadius.circular(10)),
        child: Text(message,
            style: GoogleFonts.hankenGrotesk(fontSize: 14, color: const Color(0xFF9F1239), height: 1.35)),
      ));
}

class AuthPrimaryButton extends StatelessWidget {
  const AuthPrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.isLoading = false,
    this.inverted = false,
    this.semanticsId,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool isLoading;
  final bool inverted; // white button on an ink background
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) {
    final bg = inverted ? Colors.white : AuthColors.ink;
    final fg = inverted ? AuthColors.ink : Colors.white;
    return testId(semanticsId, SizedBox(
      width: double.infinity,
      height: 52,
      child: FilledButton(
        onPressed: isLoading ? null : onPressed,
        style: FilledButton.styleFrom(
          backgroundColor: bg,
          disabledBackgroundColor: bg.withValues(alpha: 0.6),
          foregroundColor: fg,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
        child: isLoading
            ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(color: fg, strokeWidth: 2))
            : Text(label, style: GoogleFonts.spaceGrotesk(fontSize: 16, fontWeight: FontWeight.w600)),
      ),
    ));
  }
}

/// Several sender accounts feed one flagged account, which cashes out to a single
/// destination: the fan-in/fan-out shape MuleGraph looks for. The edges draw in
/// once, then money keeps flowing along them. Reduced motion shows a still graph.
class MoneyFlowGraph extends StatefulWidget {
  const MoneyFlowGraph({super.key});

  @override
  State<MoneyFlowGraph> createState() => _MoneyFlowGraphState();
}

class _MoneyFlowGraphState extends State<MoneyFlowGraph> with TickerProviderStateMixin {
  late final AnimationController _draw =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 1400));
  late final AnimationController _flow =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 3600));

  @override
  void initState() {
    super.initState();
    _draw.addStatusListener((status) {
      if (status == AnimationStatus.completed && !_reduceMotion) _flow.repeat();
    });
  }

  bool get _reduceMotion => MediaQuery.of(context).disableAnimations;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_reduceMotion) {
      _flow.stop();
      _draw.value = 1;
    } else if (!_draw.isAnimating && _draw.value == 0) {
      _draw.forward();
    }
  }

  @override
  void dispose() {
    _draw.dispose();
    _flow.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => RepaintBoundary(
        child: AnimatedBuilder(
          animation: Listenable.merge([_draw, _flow]),
          builder: (context, _) => CustomPaint(
            painter: _MoneyFlowPainter(
              t: Curves.easeOutCubic.transform(_draw.value),
              flow: _flow.isAnimating ? _flow.value : null,
            ),
          ),
        ),
      );
}

class _MoneyFlowPainter extends CustomPainter {
  _MoneyFlowPainter({required this.t, required this.flow});
  final double t; // 0..1 draw-in progress
  final double? flow; // 0..1 looping flow phase, null when still

  static const _senders = [
    Offset(0.04, 0.12),
    Offset(0.10, 0.52),
    Offset(0.03, 0.88),
    Offset(0.30, 0.06),
    Offset(0.28, 0.94),
  ];
  static const _mule = Offset(0.56, 0.50);
  static const _cashOut = Offset(0.92, 0.38);
  static const _bystanders = [Offset(0.74, 0.92), Offset(0.97, 0.76)];

  // Distant, unrelated accounts for depth (fixed seed so they never jump).
  static final List<(Offset, double)> _distant = () {
    final r = math.Random(7);
    return List.generate(22, (_) => (Offset(r.nextDouble(), r.nextDouble()), 0.8 + r.nextDouble() * 0.9));
  }();

  @override
  void paint(Canvas canvas, Size size) {
    Offset p(Offset o) => Offset(o.dx * size.width, o.dy * size.height);
    final mule = p(_mule);
    final cashOut = p(_cashOut);
    final inT = (t / 0.7).clamp(0.0, 1.0);
    final outT = ((t - 0.7) / 0.3).clamp(0.0, 1.0);

    // Soft amber glow behind the flagged account
    final glowRadius = size.shortestSide * 0.75;
    canvas.drawCircle(
      mule,
      glowRadius,
      Paint()
        ..shader = RadialGradient(colors: [
          AuthColors.signal.withValues(alpha: 0.13 * inT),
          AuthColors.signal.withValues(alpha: 0),
        ]).createShader(Rect.fromCircle(center: mule, radius: glowRadius)),
    );

    // Distant accounts
    final far = Paint()..color = Colors.white.withValues(alpha: 0.10);
    for (final (o, r) in _distant) {
      canvas.drawCircle(p(o), r, far);
    }

    // Unrelated faint link for context
    canvas.drawLine(
      p(_bystanders[0]),
      p(_bystanders[1]),
      Paint()
        ..color = Colors.white.withValues(alpha: 0.08)
        ..strokeWidth = 1.2,
    );

    // Fan-in edges draw during the first 70% of the draw-in
    final edge = Paint()
      ..color = Colors.white.withValues(alpha: 0.24)
      ..strokeWidth = 1.2
      ..strokeCap = StrokeCap.round;
    for (final s in _senders) {
      final from = p(s);
      canvas.drawLine(from, Offset.lerp(from, mule, inT)!, edge);
    }

    // Cash-out edge draws in the remaining 30%
    if (outT > 0) {
      canvas.drawLine(
        mule,
        Offset.lerp(mule, cashOut, outT)!,
        Paint()
          ..color = AuthColors.signal.withValues(alpha: 0.85)
          ..strokeWidth = 2
          ..strokeCap = StrokeCap.round,
      );
    }

    // Money in motion: each sender pays in on its own beat, then the flagged
    // account pays out to the cash-out account.
    double arrival = 0;
    final f = flow;
    if (f != null) {
      final coin = Paint()..color = Colors.white;
      for (var i = 0; i < _senders.length; i++) {
        final local = (f - i * 0.09) % 1.0;
        if (local < 0.5) {
          final k = Curves.easeIn.transform(local / 0.5);
          final pos = Offset.lerp(p(_senders[i]), mule, k)!;
          coin.color = Colors.white.withValues(alpha: 0.9 * math.sin(math.pi * local / 0.5).clamp(0.0, 1.0));
          canvas.drawCircle(pos, 2.4, coin);
        }
        // Halo swells briefly as each payment lands
        final sinceLanding = local - 0.5;
        if (sinceLanding >= 0 && sinceLanding < 0.12) {
          arrival = math.max(arrival, 1 - sinceLanding / 0.12);
        }
      }
      if (f > 0.62 && f < 0.95) {
        final k = Curves.easeInOut.transform((f - 0.62) / 0.33);
        final pos = Offset.lerp(mule, cashOut, k)!;
        canvas.drawCircle(pos, 6, Paint()..color = AuthColors.signal.withValues(alpha: 0.25));
        canvas.drawCircle(pos, 3.2, Paint()..color = AuthColors.signal);
      }
    }

    final node = Paint()..color = Colors.white.withValues(alpha: 0.85);
    for (final s in _senders) {
      canvas.drawCircle(p(s), 4, node);
    }
    final faint = Paint()..color = Colors.white.withValues(alpha: 0.2);
    for (final b in _bystanders) {
      canvas.drawCircle(p(b), 3, faint);
    }
    canvas.drawCircle(cashOut, 5, Paint()..color = Colors.white.withValues(alpha: 0.3 + 0.55 * outT));

    // Flagged account
    canvas.drawCircle(
      mule,
      9 + 9 * inT + 5 * arrival,
      Paint()..color = AuthColors.signal.withValues(alpha: 0.18 * inT + 0.08 * arrival),
    );
    canvas.drawCircle(mule, 8, Paint()..color = AuthColors.signal);
  }

  @override
  bool shouldRepaint(_MoneyFlowPainter old) => old.t != t || old.flow != flow;
}
