import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme.dart';

int _gcd(int a, int b) => b == 0 ? a : _gcd(b, a % b);

/// Points along a closed hypotrochoid (a point on a circle rolling inside a larger one).
List<Offset> hypotrochoid(int bigR, int smallR, double d, double scale, {int steps = 900}) {
  final turns = smallR / _gcd(bigR, smallR); // laps for the curve to close
  final end = 2 * math.pi * turns;
  final k = (bigR - smallR) / smallR;
  return [
    for (var i = 0; i <= steps; i++)
      () {
        final t = end * i / steps;
        return Offset(
          ((bigR - smallR) * math.cos(t) + d * math.cos(k * t)) * scale,
          ((bigR - smallR) * math.sin(t) - d * math.sin(k * t)) * scale,
        );
      }(),
  ];
}

/// Guilloche: the fine looping linework printed on banknotes and cheques to make them hard
/// to forge. A few nested bands, drawn once, with one seal-coloured dot at the centre.
class Rosette extends StatelessWidget {
  const Rosette({super.key, this.size = 28, this.color = AppTheme.thread, this.bands = 1, this.dot = true});

  final double size;
  final Color color;

  /// 1 is the small mark; more nest wider bands for a splash or empty state.
  final int bands;
  final bool dot;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
        child: SizedBox(width: size, height: size, child: CustomPaint(painter: _RosettePainter(color, bands, dot))),
      );
}

class _RosettePainter extends CustomPainter {
  _RosettePainter(this.color, this.bands, this.dot);
  final Color color;
  final int bands;
  final bool dot;

  // (R, r, d) outermost first; scaled so the widest band touches the edge.
  static const _shapes = [(10, 6, 5.4), (12, 5, 6.5), (9, 4, 4.2), (7, 3, 3.0)];

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeJoin = StrokeJoin.round
      ..strokeWidth = bands == 1 ? size.width / 30 : 0.8;
    for (var b = 0; b < bands.clamp(1, _shapes.length); b++) {
      final (r1, r2, d) = _shapes[b];
      // Largest reach of the curve is (R - r) + d.
      final reach = (r1 - r2) + d;
      final scale = size.width / 2 * (1 - b * 0.16) / reach * 0.96;
      final pts = hypotrochoid(r1, r2, d, scale, steps: bands == 1 ? 360 : 900);
      final path = Path()..moveTo(c.dx + pts.first.dx, c.dy + pts.first.dy);
      for (final p in pts.skip(1)) {
        path.lineTo(c.dx + p.dx, c.dy + p.dy);
      }
      canvas.drawPath(path, stroke);
    }
    if (dot) canvas.drawCircle(c, size.width * 0.07, Paint()..color = AppTheme.sealOnInk);
  }

  @override
  bool shouldRepaint(_RosettePainter old) => old.color != color || old.bands != bands || old.dot != dot;
}
