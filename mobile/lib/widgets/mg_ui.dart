import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/api_service.dart';
import '../theme.dart';
import 'auth_ui.dart' show AuthColors;
import 'test_ids.dart';

/// Shared look for every signed-in screen (the web app's "security print"): an ink header with the
/// page title, over a paper sheet holding the content. The seal red is kept for accounts that look
/// like mules, so it always means the same thing; the thread blue marks what you can tap.
class MgColors {
  static const ink = AuthColors.ink;
  static const paper = AuthColors.paper;
  static const sheet = AppTheme.surface; // panels
  static const slate = AuthColors.slate;
  static const line = AuthColors.line;
  static const thread = AppTheme.thread;
  static const seal = AppTheme.danger; // High tier, on paper
  static const sealOnInk = AppTheme.sealOnInk;
  static const ochre = AppTheme.warning; // Medium tier
  static const verdigris = AppTheme.success; // verified, matched
}

TextStyle mgDisplay(double size, [Color color = MgColors.ink]) =>
    GoogleFonts.schibstedGrotesk(fontSize: size, fontWeight: FontWeight.w600, color: color, height: 1.15);
TextStyle mgBody(double size, [Color color = MgColors.slate]) =>
    GoogleFonts.ibmPlexSans(fontSize: size, color: color, height: 1.4);
TextStyle mgMono(double size, [Color color = MgColors.ink]) => GoogleFonts.ibmPlexMono(
    fontSize: size, fontWeight: FontWeight.w500, color: color, fontFeatures: const [FontFeature.tabularFigures()]);

/// Page scaffold. [header] sits under the title on the ink background; [body]
/// goes on the paper sheet, which always reaches the bottom of the screen.
class MgPage extends StatelessWidget {
  const MgPage({
    super.key,
    required this.title,
    required this.body,
    this.subtitle,
    this.header,
    this.actions = const [],
    this.onRefresh,
    this.bottomBar,
    this.bottomPadding = 32,
    this.titleId,
    this.backId,
    this.measureBody = true,
  });

  final String title;
  final String? subtitle;
  final Widget? header;
  final Widget body;
  final List<Widget> actions;
  final Future<void> Function()? onRefresh;
  final Widget? bottomBar;
  final double bottomPadding;
  final String? titleId; // QA only
  final String? backId; // QA only
  // false for long forms: SliverFillRemaining pre-computes the body's height, and a low guess overflows.
  // The body then cannot use Expanded or centre itself vertically.
  final bool measureBody;

  @override
  Widget build(BuildContext context) {
    final canPop = Navigator.canPop(context);
    final top = MediaQuery.paddingOf(context).top;
    final muted = Colors.white.withValues(alpha: 0.68);

    final content = Container(
      color: MgColors.paper,
      padding: EdgeInsets.fromLTRB(20, 24, 20, bottomPadding),
      child: body,
    );

    Widget scroll = CustomScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverToBoxAdapter(
          child: Padding(
            padding: EdgeInsets.fromLTRB(20, top + (canPop || actions.isNotEmpty ? 4 : 20), 20, 22),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (canPop || actions.isNotEmpty)
                  Row(
                    children: [
                      if (canPop)
                        Transform.translate(
                          offset: const Offset(-12, 0),
                          child: testId(backId, IconButton(
                            tooltip: 'Back',
                            onPressed: () => Navigator.maybePop(context),
                            icon: const Icon(Icons.arrow_back, color: Colors.white),
                          )),
                        ),
                      const Spacer(),
                      ...actions,
                    ],
                  ),
                if (canPop || actions.isNotEmpty) const SizedBox(height: 4),
                testId(titleId, Text(title, style: mgDisplay(26, Colors.white).copyWith(fontWeight: FontWeight.w700, letterSpacing: -0.5))),
                if (subtitle != null) ...[
                  const SizedBox(height: 6),
                  Text(subtitle!, style: mgBody(14, muted)),
                ],
                if (header != null) ...[const SizedBox(height: 20), header!],
              ],
            ),
          ),
        ),
        if (measureBody)
          SliverFillRemaining(hasScrollBody: false, child: content)
        else ...[
          SliverToBoxAdapter(child: content),
          const SliverFillRemaining(hasScrollBody: false, child: ColoredBox(color: MgColors.paper)),
        ],
      ],
    );
    if (onRefresh != null) {
      scroll = RefreshIndicator(onRefresh: onRefresh!, color: MgColors.ink, child: scroll);
    }

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: MgColors.ink,
        body: scroll,
        bottomNavigationBar: bottomBar,
      ),
    );
  }
}

class MgSectionTitle extends StatelessWidget {
  const MgSectionTitle(this.title, [this.subtitle, Key? key]) : super(key: key);
  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: mgDisplay(19)),
            if (subtitle != null) ...[
              const SizedBox(height: 2),
              Text(subtitle!, style: mgBody(14)),
            ],
          ],
        ),
      );
}

/// Panel holding a list of rows separated by hairlines.
class MgPanel extends StatelessWidget {
  const MgPanel({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(
          color: MgColors.sheet,
          borderRadius: BorderRadius.circular(6),
          border: Border.all(color: MgColors.line),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          children: [
            for (var i = 0; i < children.length; i++) ...[
              if (i > 0) const Divider(height: 1, thickness: 1, color: MgColors.line),
              children[i],
            ],
          ],
        ),
      );
}

/// Label on the left, value on the right; the value wraps instead of overflowing.
class MgFactRow extends StatelessWidget {
  const MgFactRow(this.label, this.value, {super.key, this.mono = false, this.semanticsId});
  final String label;
  final String value;
  final bool mono;
  final String? semanticsId; // QA only: id of the value text

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(width: 118, child: Text(label, style: mgBody(14))),
            const SizedBox(width: 12),
            Expanded(
              child: testId(semanticsId, Text(
                value,
                textAlign: TextAlign.right,
                style: mono ? mgMono(14) : mgBody(15, MgColors.ink).copyWith(fontWeight: FontWeight.w600),
              )),
            ),
          ],
        ),
      );
}

class MgEmptyNote extends StatelessWidget {
  const MgEmptyNote(this.text, {super.key, this.semanticsId});
  final String text;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) => testId(semanticsId, Text(text, style: mgBody(14)));
}

/// Empty or error state: what happened and what to do next.
class MgMessage extends StatelessWidget {
  const MgMessage({
    super.key,
    required this.icon,
    required this.title,
    required this.body,
    this.actionLabel,
    this.onAction,
    this.semanticsId,
  });

  /// For a failed load: shows the API's message and a retry button.
  factory MgMessage.error(Object error, {required VoidCallback onRetry, String? semanticsId}) => MgMessage(
        icon: Icons.cloud_off_outlined,
        title: error is ApiException && error.statusCode == null
            ? "Can't reach the MuleGraph server"
            : "Couldn't load this",
        body: apiErrorText(error),
        actionLabel: 'Try again',
        onAction: onRetry,
        semanticsId: semanticsId,
      );

  final IconData icon;
  final String title;
  final String body;
  final String? actionLabel;
  final VoidCallback? onAction;

  /// QA only: prefix for `<id>_title`, `<id>_body` and `<id>_action`.
  final String? semanticsId;

  String? _id(String part) => semanticsId == null ? null : '${semanticsId}_$part';

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 32, color: MgColors.slate),
            const SizedBox(height: 14),
            testId(_id('title'), Text(title, style: mgDisplay(19))),
            const SizedBox(height: 6),
            testId(_id('body'), Text(body, style: mgBody(14))),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 18),
              MgButton(label: actionLabel!, onPressed: onAction, expand: false, semanticsId: _id('action')),
            ],
          ],
        ),
      );
}

String apiErrorText(Object error) =>
    error is ApiException ? error.message : 'Something went wrong. Try again.';

/// Grey placeholder blocks shown while a sheet loads.
class MgSkeleton extends StatelessWidget {
  const MgSkeleton({super.key, this.rows = 3});
  final int rows;

  @override
  Widget build(BuildContext context) {
    Widget block(double h) => Container(
          height: h,
          margin: const EdgeInsets.only(bottom: 12),
          decoration:
              BoxDecoration(color: MgColors.ink.withValues(alpha: 0.05), borderRadius: BorderRadius.circular(6)),
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        FractionallySizedBox(widthFactor: 0.5, child: block(22)),
        for (var i = 0; i < rows; i++) block(68),
      ],
    );
  }
}

/// Primary (thread blue) or secondary (outlined) button.
class MgButton extends StatelessWidget {
  const MgButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.secondary = false,
    this.loading = false,
    this.expand = true,
    this.semanticsId,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool secondary;
  final bool loading;
  final bool expand;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) {
    final fg = secondary ? MgColors.ink : Colors.white;
    final child = loading
        ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(color: fg, strokeWidth: 2))
        : Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[Icon(icon, size: 20), const SizedBox(width: 8)],
              Flexible(
                child: Text(label,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.schibstedGrotesk(fontSize: 15, fontWeight: FontWeight.w600)),
              ),
            ],
          );
    final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(4));
    const padding = EdgeInsets.symmetric(horizontal: 20);
    final button = secondary
        ? OutlinedButton(
            onPressed: loading ? null : onPressed,
            style: OutlinedButton.styleFrom(
              foregroundColor: MgColors.ink,
              backgroundColor: MgColors.sheet,
              side: const BorderSide(color: MgColors.line),
              shape: shape,
              padding: padding,
            ),
            child: child,
          )
        : FilledButton(
            onPressed: loading ? null : onPressed,
            style: FilledButton.styleFrom(
              backgroundColor: MgColors.thread,
              foregroundColor: Colors.white,
              disabledBackgroundColor: MgColors.thread.withValues(alpha: 0.4),
              disabledForegroundColor: Colors.white,
              shape: shape,
              padding: padding,
            ),
            child: child,
          );
    return testId(semanticsId, SizedBox(width: expand ? double.infinity : null, height: 52, child: button));
  }
}

/// Two or three mutually exclusive choices, e.g. All cases / My cases.
class MgSegmented<T> extends StatelessWidget {
  const MgSegmented(
      {super.key, required this.options, required this.selected, required this.onChanged, this.semanticsIdOf});
  final List<(T, String)> options;
  final T selected;
  final ValueChanged<T> onChanged;
  final String Function(T value)? semanticsIdOf; // QA only: id for each option

  @override
  Widget build(BuildContext context) => Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final (value, label) in options)
            Semantics(
              identifier: semanticsIdOf?.call(value),
              selected: value == selected,
              button: true,
              child: Material(
                color: value == selected ? MgColors.ink : MgColors.sheet,
                shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(4),
                    side: BorderSide(color: value == selected ? MgColors.ink : MgColors.line)),
                child: InkWell(
                  customBorder: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                  onTap: () => onChanged(value),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
                    child: Text(
                      label,
                      style: GoogleFonts.ibmPlexSans(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        color: value == selected ? Colors.white : MgColors.ink,
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ],
      );
}

/// Small status label. [flagged] uses the seal red that marks suspected mules.
class MgPill extends StatelessWidget {
  const MgPill(this.text, {super.key, this.flagged = false, this.semanticsId});
  final String text;
  final bool flagged;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) => testId(semanticsId, Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: flagged ? MgColors.seal.withValues(alpha: 0.1) : MgColors.ink.withValues(alpha: 0.06),
          borderRadius: BorderRadius.circular(3),
        ),
        child: Text(
          text,
          style: GoogleFonts.ibmPlexSans(
            fontSize: 12,
            fontWeight: FontWeight.w700,
            color: flagged ? MgColors.seal : MgColors.ink,
          ),
        ),
      ));
}

/// Colour of a risk tier: seal red for High, ochre for Medium, a neutral grey-green for the rest, so
/// the red stays rare enough to mean something.
Color tierColor(String? tier) => switch (tier) {
      'high' => MgColors.seal,
      'medium' => MgColors.ochre,
      _ => MgColors.slate,
    };

/// Suspect score (0-100) from the server, stamped in a square outlined in its tier colour. The
/// number is the badge's only text, so screen readers hear just the score.
class MgScoreBadge extends StatelessWidget {
  const MgScoreBadge({super.key, required this.score, required this.tier, this.size = 48});
  final int score;
  final String tier;
  final double size;

  @override
  Widget build(BuildContext context) {
    final color = tierColor(tier);
    final high = tier == 'high';
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: high ? color.withValues(alpha: 0.08) : Colors.transparent,
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: color.withValues(alpha: tier == 'low' ? 0.45 : 1), width: high ? 1.6 : 1.2),
      ),
      child: Text(
        '$score',
        style: mgDisplay(size * 0.4, high ? color : MgColors.ink)
            .copyWith(height: 1, fontWeight: FontWeight.w700, fontFeatures: const [FontFeature.tabularFigures()]),
      ),
    );
  }
}

String tierLabel(String tier) => switch (tier) { 'high' => 'High risk', 'medium' => 'Medium risk', _ => 'Low risk' };

/// One payment: sender over receiver, amount and time on the right.
class MgPaymentRow extends StatelessWidget {
  const MgPaymentRow({super.key, required this.tx, this.onTap, this.semanticsId});
  final Map<String, dynamic> tx;
  final VoidCallback? onTap;
  final String? semanticsId; // QA only

  @override
  Widget build(BuildContext context) {
    final time = parseTime(tx['timestamp']);
    Widget id(String text) => Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: mgMono(13));
    final row = Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // From and to on their own lines so full account IDs fit
          const Padding(padding: EdgeInsets.only(top: 4), child: _FlowMarker()),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                id(tx['sender_id'].toString()),
                const SizedBox(height: 6),
                id(tx['receiver_id'].toString()),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(formatRupees(toDouble(tx['amount'])), style: mgDisplay(16)),
              const SizedBox(height: 3),
              Text(time == null ? '' : relativeTime(time), style: mgBody(12)),
            ],
          ),
        ],
      ),
    );
    return testId(semanticsId, onTap == null ? row : InkWell(onTap: onTap, child: row));
  }
}

/// Hollow "from" dot joined by a line to a solid "to" dot.
class _FlowMarker extends StatelessWidget {
  const _FlowMarker();

  @override
  Widget build(BuildContext context) =>
      SizedBox(width: 10, height: 30, child: CustomPaint(painter: _FlowMarkerPainter()));
}

class _FlowMarkerPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final x = size.width / 2;
    final color = MgColors.ink.withValues(alpha: 0.45);
    canvas.drawLine(Offset(x, 6), Offset(x, size.height - 6), Paint()
      ..color = color
      ..strokeWidth = 1.2);
    canvas.drawCircle(Offset(x, 4), 3.2, Paint()..color = MgColors.sheet);
    canvas.drawCircle(
        Offset(x, 4),
        3.2,
        Paint()
          ..color = color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.4);
    canvas.drawCircle(Offset(x, size.height - 4), 3.4, Paint()..color = MgColors.ink);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Accounts paying out at least this share of what they receive are marked in red.
const passThroughFlag = 80;

int passThroughPercent(double received, double sent) => received <= 0 ? 0 : (sent / received * 100).round();

// ───────────────────────────── Formatting ─────────────────────────────

/// Indian-style short amounts: ₹27.9 Cr, ₹14.4 L, ₹30.9 K, ₹512.
String formatRupees(double v) {
  String trim(double x) => x >= 100 ? x.toStringAsFixed(0) : x.toStringAsFixed(1).replaceAll(RegExp(r'\.0$'), '');
  if (v >= 1e7) return '₹${trim(v / 1e7)} Cr';
  if (v >= 1e5) return '₹${trim(v / 1e5)} L';
  if (v >= 1e3) return '₹${trim(v / 1e3)} K';
  return '₹${v.toStringAsFixed(0)}';
}

/// 9124 → 9,124
String formatCount(int n) {
  final s = n.toString();
  final buf = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) buf.write(',');
    buf.write(s[i]);
  }
  return buf.toString();
}

double toDouble(Object? v) => v is num ? v.toDouble() : double.tryParse(v?.toString() ?? '') ?? 0;

/// API timestamps are UTC; everything shown is in the phone's local time.
DateTime? parseTime(Object? v) => DateTime.tryParse(v?.toString() ?? '')?.toLocal();

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
String shortDate(DateTime d) => '${d.day} ${_months[d.month - 1]}';
String longDate(DateTime d) => '${d.day} ${_months[d.month - 1]} ${d.year}';
String clockTime(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
String dateTimeLabel(DateTime d) => '${longDate(d)}, ${clockTime(d)}';

String relativeTime(DateTime t) {
  final diff = DateTime.now().difference(t);
  if (diff.inMinutes < 1) return 'Just now';
  if (diff.inMinutes < 60) return '${diff.inMinutes} min ago';
  if (diff.inHours < 24) return diff.inHours == 1 ? '1 hour ago' : '${diff.inHours} hours ago';
  if (diff.inDays < 7) return diff.inDays == 1 ? 'Yesterday' : '${diff.inDays} days ago';
  return shortDate(t);
}

/// 0.25 → "15 seconds", 4 → "4 minutes", 90 → "1.5 hours"
String formatMinutes(double minutes) {
  if (minutes < 1) {
    final s = (minutes * 60).round();
    return '$s second${s == 1 ? '' : 's'}';
  }
  if (minutes < 60) {
    final m = minutes.round();
    return '$m minute${m == 1 ? '' : 's'}';
  }
  final h = (minutes / 60).toStringAsFixed(1).replaceAll(RegExp(r'\.0$'), '');
  return '$h hour${h == '1' ? '' : 's'}';
}
