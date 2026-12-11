import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';
import 'account_investigation_screen.dart';
import '../widgets/test_ids.dart';

/// One account's money flow drawn as a graph: who paid it on the left, who it
/// paid on the right. Line thickness follows the amount. Tap a dot to open it.
class AccountNetworkScreen extends StatefulWidget {
  const AccountNetworkScreen({super.key, required this.accountId});
  final String accountId;

  @override
  State<AccountNetworkScreen> createState() => _AccountNetworkScreenState();
}

class _AccountNetworkScreenState extends State<AccountNetworkScreen> {
  static const _maxPerSide = 8;
  final _api = ApiService();
  List<_Link>? _payers;
  List<_Link>? _payees;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final edges = (await _api.fetchAccountNetwork(widget.accountId)).cast<Map<String, dynamic>>();
      // The API returns one edge per payment; add them up per counterparty.
      final paidIn = <String, double>{};
      final paidOut = <String, double>{};
      for (final e in edges) {
        final source = e['source'] as Map<String, dynamic>;
        final target = e['target'] as Map<String, dynamic>;
        final total = e['total'] != null
            ? toDouble(e['total'])
            : toDouble(e['amount']?.toString().replaceAll(RegExp(r'[^0-9.]'), ''));
        if (target['id'] == widget.accountId && source['id'] != widget.accountId) {
          final id = source['id'].toString();
          paidIn[id] = (paidIn[id] ?? 0) + total;
        } else if (source['id'] == widget.accountId && target['id'] != widget.accountId) {
          final id = target['id'].toString();
          paidOut[id] = (paidOut[id] ?? 0) + total;
        }
      }
      final payers = [for (final e in paidIn.entries) _Link(e.key, e.value)];
      final payees = [for (final e in paidOut.entries) _Link(e.key, e.value)];
      payers.sort((a, b) => b.total.compareTo(a.total));
      payees.sort((a, b) => b.total.compareTo(a.total));
      if (!mounted) return;
      setState(() {
        _payers = payers;
        _payees = payees;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
    }
  }

  void _openAccount(String id) =>
      Navigator.push(context, MaterialPageRoute(builder: (_) => AccountInvestigationScreen(accountId: id)));

  @override
  Widget build(BuildContext context) {
    return MgPage(
      title: 'Money network',
      titleId: 'account_network_title',
      backId: 'account_network_back',
      subtitle: widget.accountId,
      onRefresh: _load,
      body: _buildBody(),
    );
  }

  Widget _buildBody() {
    final payers = _payers;
    final payees = _payees;
    if (_error != null && payers == null) {
      return MgMessage.error(_error!, onRetry: _load, semanticsId: 'account_network_error');
    }
    if (payers == null || payees == null) return const MgSkeleton(rows: 4);
    if (payers.isEmpty && payees.isEmpty) {
      return const MgMessage(
        icon: Icons.hub_outlined,
        title: 'No connections',
        body: 'This account has not sent or received any payment in the data.',
        semanticsId: 'account_network_empty',
      );
    }

    final shownIn = payers.take(_maxPerSide).toList();
    final shownOut = payees.take(_maxPerSide).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Text('Paid it', style: mgDisplay(15))),
            Expanded(child: Text('It paid', textAlign: TextAlign.right, style: mgDisplay(15))),
          ],
        ),
        const SizedBox(height: 8),
        Container(
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: MgColors.line),
          ),
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: testId('account_network_graph', _FlowGraph(
            accountId: widget.accountId,
            payers: shownIn,
            payees: shownOut,
            payerCount: payers.length,
            payeeCount: payees.length,
            onTapAccount: _openAccount,
          )),
        ),
        const SizedBox(height: 12),
        testId('account_network_caption', Text(
          'Showing the ${shownIn.length} largest of ${payers.length} payers and '
          '${shownOut.length} of ${payees.length} payees. Thicker lines moved more money. '
          'Tap an account to open it.',
          style: mgBody(13),
        )),
        const SizedBox(height: 24),
        MgButton(
          label: 'Open ${widget.accountId}',
          semanticsId: 'account_network_open_account',
          onPressed: () => _openAccount(widget.accountId),
        ),
      ],
    );
  }
}

class _Link {
  _Link(this.id, this.total);
  final String id;
  final double total;
}

class _FlowGraph extends StatelessWidget {
  const _FlowGraph({
    required this.accountId,
    required this.payers,
    required this.payees,
    required this.payerCount,
    required this.payeeCount,
    required this.onTapAccount,
  });

  final String accountId;
  final List<_Link> payers;
  final List<_Link> payees;
  final int payerCount; // all payers and payees, not only the ones drawn
  final int payeeCount;
  final ValueChanged<String> onTapAccount;

  static const _rowHeight = 40.0;

  @override
  Widget build(BuildContext context) {
    final rows = math.max(math.max(payers.length, payees.length), 3);
    // Fixed height, full width. No LayoutBuilder: the page sheet measures its
    // content's intrinsic height, which LayoutBuilder can't report.
    return Semantics(
      label: '$accountId received from $payerCount ${payerCount == 1 ? 'account' : 'accounts'} '
          'and paid $payeeCount ${payeeCount == 1 ? 'account' : 'accounts'}',
      child: SizedBox(
        width: double.infinity,
        height: rows * _rowHeight,
        child: Builder(
          builder: (context) => GestureDetector(
            onTapUp: (details) {
              final size = (context.findRenderObject() as RenderBox).size;
              final hit = _GraphLayout(size, payers, payees).hitTest(details.localPosition);
              if (hit != null) onTapAccount(hit == '' ? accountId : hit);
            },
            child: CustomPaint(painter: _FlowPainter(payers, payees)),
          ),
        ),
      ),
    );
  }
}

/// Node positions shared by painting and tap detection.
class _GraphLayout {
  _GraphLayout(this.size, this.payers, this.payees) {
    final leftX = 92.0;
    final rightX = size.width - 92.0;
    center = Offset(size.width / 2, size.height / 2);
    Offset at(double x, int i, int n) => Offset(x, size.height * (i + 0.5) / n);
    left = [for (var i = 0; i < payers.length; i++) at(leftX, i, payers.length)];
    right = [for (var i = 0; i < payees.length; i++) at(rightX, i, payees.length)];
    final all = [...payers, ...payees].map((l) => l.total);
    maxTotal = all.isEmpty ? 1 : all.reduce(math.max);
  }

  final Size size;
  final List<_Link> payers;
  final List<_Link> payees;
  late final Offset center;
  late final List<Offset> left;
  late final List<Offset> right;
  late final double maxTotal;

  double strokeFor(double total) => 1 + 5 * math.sqrt(total / maxTotal);

  /// Account id of the dot (or its label) under [p]; '' for the centre account.
  String? hitTest(Offset p) {
    if ((p - center).distance < 28) return '';
    for (var i = 0; i < left.length; i++) {
      if ((p.dy - left[i].dy).abs() < 18 && p.dx < left[i].dx + 18) return payers[i].id;
    }
    for (var i = 0; i < right.length; i++) {
      if ((p.dy - right[i].dy).abs() < 18 && p.dx > right[i].dx - 18) return payees[i].id;
    }
    return null;
  }
}

class _FlowPainter extends CustomPainter {
  _FlowPainter(this.payers, this.payees);
  final List<_Link> payers;
  final List<_Link> payees;

  @override
  void paint(Canvas canvas, Size size) {
    final l = _GraphLayout(size, payers, payees);
    void flow(Offset from, Offset to, double total) {
      final path = Path()
        ..moveTo(from.dx, from.dy)
        ..cubicTo((from.dx + to.dx) / 2, from.dy, (from.dx + to.dx) / 2, to.dy, to.dx, to.dy);
      canvas.drawPath(
        path,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round
          ..strokeWidth = l.strokeFor(total)
          ..color = MgColors.ink.withValues(alpha: 0.22),
      );
    }

    for (var i = 0; i < l.left.length; i++) {
      flow(l.left[i], l.center, l.payers[i].total);
    }
    for (var i = 0; i < l.right.length; i++) {
      flow(l.center, l.right[i], l.payees[i].total);
    }

    final dot = Paint()..color = MgColors.ink;
    final label = GoogleFonts.jetBrainsMono(fontSize: 11, fontWeight: FontWeight.w600, color: MgColors.ink);
    final amount = GoogleFonts.hankenGrotesk(fontSize: 11, color: MgColors.slate);
    void text(String s, TextStyle style, Offset anchor, {required bool alignRight, double maxWidth = 76}) {
      final tp = TextPainter(
        text: TextSpan(text: s, style: style),
        textDirection: TextDirection.ltr,
        maxLines: 1,
        ellipsis: '…',
      )..layout(maxWidth: maxWidth);
      tp.paint(canvas, Offset(alignRight ? anchor.dx - tp.width : anchor.dx, anchor.dy - tp.height / 2));
    }

    for (var i = 0; i < l.left.length; i++) {
      final p = l.left[i];
      canvas.drawCircle(p, 4.5, dot);
      text(l.payers[i].id, label, p + const Offset(-10, -7), alignRight: true);
      text(formatRupees(l.payers[i].total), amount, p + const Offset(-10, 8), alignRight: true);
    }
    for (var i = 0; i < l.right.length; i++) {
      final p = l.right[i];
      canvas.drawCircle(p, 4.5, dot);
      text(l.payees[i].id, label, p + const Offset(10, -7), alignRight: false);
      text(formatRupees(l.payees[i].total), amount, p + const Offset(10, 8), alignRight: false);
    }

    canvas.drawCircle(l.center, 22, Paint()..color = MgColors.ink.withValues(alpha: 0.08));
    canvas.drawCircle(l.center, 11, Paint()..color = MgColors.ink);
    canvas.drawCircle(l.center, 4, Paint()..color = Colors.white);
  }

  @override
  bool shouldRepaint(_FlowPainter old) => old.payers != payers || old.payees != payees;
}
