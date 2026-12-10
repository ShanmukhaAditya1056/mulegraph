import 'dart:math';
import 'package:flutter/material.dart';
import '../theme.dart';
import 'analysis_details_screen.dart';
import 'graph_screen.dart';
import 'transaction_timeline_screen.dart';

class AnalysisResultScreen extends StatefulWidget {
  final String vpa;
  const AnalysisResultScreen({super.key, this.vpa = 'user123@okaxis'});

  @override
  State<AnalysisResultScreen> createState() => _AnalysisResultScreenState();
}

class _AnalysisResultScreenState extends State<AnalysisResultScreen> {
  int _activeTabIndex = 0;
  bool _isFreezing = false;
  bool _isFrozen = false;

  void _showFreezeModal() {
    showDialog(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (context, setModalState) {
          return AlertDialog(
            backgroundColor: const Color(0xFFF8F9FF).withOpacity(0.85),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            contentPadding: const EdgeInsets.all(24),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 52,
                  height: 52,
                  decoration: BoxDecoration(
                    color: _isFrozen ? const Color(0xFF82F5C1).withOpacity(0.4) : const Color(0xFFFFDAD6),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    _isFrozen ? Icons.check_circle : Icons.lock,
                    color: _isFrozen ? const Color(0xFF006C4A) : const Color(0xFFBA1A1A),
                    size: 28,
                  ),
                ),
                const SizedBox(height: 16),
                Text(
                  _isFrozen ? 'Account Frozen' : 'Confirm Account Freeze',
                  style: const TextStyle(
                    fontFamily: 'Space Grotesk',
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF0B1C30),
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  _isFrozen
                      ? 'UPI rails for ${widget.vpa} have been revoked and NPCI Fraud Central notified.'
                      : 'This action will immediately revoke UPI rails for ${widget.vpa} and push an alert to NPCI Fraud Central.',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontFamily: 'Hanken Grotesk',
                    fontSize: 13,
                    color: Color(0xFF44474D),
                  ),
                ),
                const SizedBox(height: 24),
                if (!_isFrozen) ...[
                  SizedBox(
                    width: double.infinity,
                    height: 44,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0F1E36), foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), padding: const EdgeInsets.symmetric(vertical: 14)),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      onPressed: _isFreezing
                          ? null
                          : () async {
                              setModalState(() => _isFreezing = true);
                              await Future.delayed(const Duration(milliseconds: 900));
                              setModalState(() {
                                _isFreezing = false;
                                _isFrozen = true;
                              });
                              setState(() {
                                _isFrozen = true;
                              });
                              await Future.delayed(const Duration(milliseconds: 1200));
                              if (dialogCtx.mounted) Navigator.pop(dialogCtx);
                            },
                      child: _isFreezing
                          ? const Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                                ),
                                SizedBox(width: 8),
                                Text('Freezing Rails...'),
                              ],
                            )
                          : const Text(
                              'Confirm Instant Freeze',
                              style: TextStyle(fontFamily: 'Space Grotesk', fontWeight: FontWeight.w600),
                            ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  SizedBox(
                    width: double.infinity,
                    height: 40,
                    child: TextButton(
                      onPressed: () => Navigator.pop(dialogCtx),
                      child: const Text(
                        'Dismiss',
                        style: TextStyle(fontFamily: 'Hanken Grotesk', color: Color(0xFF44474D)),
                      ),
                    ),
                  ),
                ] else ...[
                  SizedBox(
                    width: double.infinity,
                    height: 44,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0F1E36), foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), padding: const EdgeInsets.symmetric(vertical: 14)),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      onPressed: () => Navigator.pop(dialogCtx),
                      child: const Text(
                        'Done',
                        style: TextStyle(fontFamily: 'Space Grotesk', fontWeight: FontWeight.w600),
                      ),
                    ),
                  ),
                ]
              ],
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8F9FF),
      appBar: AppBar(
        backgroundColor: const Color(0xFFF8F9FF).withOpacity(0.85).withOpacity(0.9),
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new, size: 20, color: Color(0xFF0B1C30)),
          onPressed: () => Navigator.pop(context),
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: const [
            Text(
              'Node Investigation',
              style: TextStyle(
                fontFamily: 'Space Grotesk',
                fontSize: 16,
                fontWeight: FontWeight.w700,
                color: Color(0xFF0B1C30),
              ),
            ),
            Text(
              'CASE DOSSIER',
              style: TextStyle(
                fontFamily: 'JetBrains Mono',
                fontSize: 9,
                fontWeight: FontWeight.w700,
                color: Color(0xFF75777E),
                letterSpacing: 0.8,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.share_outlined, size: 20, color: Color(0xFF44474D)),
            onPressed: () {},
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: Stack(
        children: [
          SingleChildScrollView(
            padding: const EdgeInsets.only(left: 16, right: 16, top: 16, bottom: 100),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Target Account Dossier Header Card
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(12),
                    boxShadow: [
                      BoxShadow(
                        color: const Color(0xFF0B1C30).withOpacity(0.03),
                        blurRadius: 10,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Column(
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 44,
                                height: 44,
                                decoration: BoxDecoration(
                                  color: const Color(0xFFDCE9FF),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: const Icon(
                                  Icons.account_balance_wallet,
                                  color: Color(0xFF0F1E36),
                                  size: 24,
                                ),
                              ),
                              const SizedBox(width: 12),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Text(
                                        widget.vpa,
                                        style: const TextStyle(
                                          fontFamily: 'Space Grotesk',
                                          fontSize: 15,
                                          fontWeight: FontWeight.w700,
                                          color: Color(0xFF0B1C30),
                                        ),
                                      ),
                                      const SizedBox(width: 4),
                                      const Icon(Icons.verified, size: 14, color: Color(0xFF006C4A)),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Row(
                                    children: const [
                                      Text(
                                        'NODE ID: ',
                                        style: TextStyle(
                                          fontFamily: 'JetBrains Mono',
                                          fontSize: 9,
                                          color: Color(0xFF75777E),
                                        ),
                                      ),
                                      Text(
                                        '1c6dd0eb',
                                        style: TextStyle(
                                          fontFamily: 'JetBrains Mono',
                                          fontSize: 10,
                                          fontWeight: FontWeight.w700,
                                          color: Color(0xFF0B1C30),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ],
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFDAD6),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.circle, size: 6, color: Color(0xFFBA1A1A)),
                                SizedBox(width: 4),
                                Text(
                                  'HIGH RISK MULE',
                                  style: TextStyle(
                                    fontFamily: 'JetBrains Mono',
                                    fontSize: 9,
                                    fontWeight: FontWeight.w800,
                                    color: Color(0xFF93000A),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 16),

                      // Quick Action Interventions
                      Row(
                        children: [
                          Expanded(
                            child: SizedBox(
                              height: 40,
                              child: ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0F1E36), foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), padding: const EdgeInsets.symmetric(vertical: 14)) : const Color(0xFFBA1A1A),
                                  foregroundColor: Colors.white,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                                  elevation: 0,
                                ),
                                onPressed: _showFreezeModal,
                                icon: Icon(_isFrozen ? Icons.check : Icons.lock_clock, size: 16),
                                label: Text(
                                  _isFrozen ? 'Frozen' : 'Freeze Account',
                                  style: const TextStyle(fontFamily: 'Space Grotesk', fontSize: 13, fontWeight: FontWeight.w600),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: SizedBox(
                              height: 40,
                              child: OutlinedButton.icon(
                                style: OutlinedButton.styleFrom(
                                  backgroundColor: const Color(0xFFEFF4FF),
                                  side: BorderSide.none,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                                ),
                                onPressed: () {},
                                icon: const Icon(Icons.share, size: 16, color: Color(0xFF0B1C30)),
                                label: const Text(
                                  'Share Dossier',
                                  style: TextStyle(
                                    fontFamily: 'Hanken Grotesk',
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600,
                                    color: Color(0xFF0B1C30),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),

                // Micro Navigation Tabs
                Container(
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEFF4FF),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    children: [
                      _buildNavTab(0, 'Overview', null),
                      _buildNavTab(1, 'Details', () {
                        Navigator.push(context, MaterialPageRoute(builder: (c) => const AnalysisDetailsScreen()));
                      }),
                      _buildNavTab(2, 'Network Ring', () {
                        Navigator.push(context, MaterialPageRoute(builder: (c) => const GraphScreen()));
                      }),
                      _buildNavTab(3, 'Timeline', () {
                        Navigator.push(context, MaterialPageRoute(builder: (c) => const TransactionTimelineScreen()));
                      }),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Hero Radial Gauge Card
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(12),
                    boxShadow: [
                      BoxShadow(
                        color: const Color(0xFF0B1C30).withOpacity(0.03),
                        blurRadius: 10,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Column(
                    children: [
                      // Radial Progress Gauge
                      SizedBox(
                        width: 150,
                        height: 150,
                        child: Stack(
                          alignment: Alignment.center,
                          children: [
                            CustomPaint(
                              size: const Size(150, 150),
                              painter: _GaugePainter(score: 88),
                            ),
                            Column(
                              mainAxisSize: MainAxisSize.min,
                              children: const [
                                Text(
                                  'COMPOSITE MULE SCORE',
                                  style: TextStyle(
                                    fontFamily: 'JetBrains Mono',
                                    fontSize: 8,
                                    color: Color(0xFF75777E),
                                    letterSpacing: 0.5,
                                  ),
                                ),
                                SizedBox(height: 4),
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  crossAxisAlignment: CrossAxisAlignment.baseline,
                                  textBaseline: TextBaseline.alphabetic,
                                  children: [
                                    Text(
                                      '88',
                                      style: TextStyle(
                                        fontFamily: 'Space Grotesk',
                                        fontSize: 34,
                                        fontWeight: FontWeight.w800,
                                        color: Color(0xFFBA1A1A),
                                      ),
                                    ),
                                    Text(
                                      '/100',
                                      style: TextStyle(
                                        fontFamily: 'Space Grotesk',
                                        fontSize: 14,
                                        fontWeight: FontWeight.w600,
                                        color: Color(0xFF75777E),
                                      ),
                                    ),
                                  ],
                                ),
                                SizedBox(height: 2),
                                Text(
                                  'CRITICAL LEVEL',
                                  style: TextStyle(
                                    fontFamily: 'JetBrains Mono',
                                    fontSize: 9,
                                    fontWeight: FontWeight.w800,
                                    color: Color(0xFFBA1A1A),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),

                      // Warning Banner
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEFF4FF),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: const [
                            Icon(Icons.warning_amber_rounded, color: Color(0xFFBA1A1A), size: 20),
                            SizedBox(width: 8),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Severe Mule Layering Detected',
                                    style: TextStyle(
                                      fontFamily: 'Space Grotesk',
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFF0B1C30),
                                    ),
                                  ),
                                  SizedBox(height: 2),
                                  Text(
                                    '8 suspicious inbound hops detected within 4 minutes, routing rapid UPI credits into offshore-linked clearing accounts.',
                                    style: TextStyle(
                                      fontFamily: 'Hanken Grotesk',
                                      fontSize: 11,
                                      color: Color(0xFF44474D),
                                      height: 1.3,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),

                // Risk Vector Breakdown Header
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        const Text(
                          'Risk Vector Breakdown',
                          style: TextStyle(
                            fontFamily: 'Space Grotesk',
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF0B1C30),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xFFDCE9FF),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: const Text(
                            '4 Vectors',
                            style: TextStyle(
                              fontFamily: 'JetBrains Mono',
                              fontSize: 9,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFF0F1E36),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const Text(
                      'REAL-TIME INGEST',
                      style: TextStyle(
                        fontFamily: 'JetBrains Mono',
                        fontSize: 9,
                        color: Color(0xFF75777E),
                        letterSpacing: 0.8,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),

                // Vector 1: Velocity
                _buildVectorCard(
                  title: 'Behavioral Velocity Risk',
                  icon: Icons.speed,
                  score: '88/100',
                  badgeText: 'High',
                  badgeColor: const Color(0xFFFFDAD6),
                  badgeTextColor: const Color(0xFFBA1A1A),
                  progress: 0.88,
                  desc: 'Rapid split-second withdrawals executed via domestic micro-ATM gateways and round-robin instant P2P transfers.',
                  detail1: 'Avg dwell: 1.4s',
                  detail2: '14 outbound transfers',
                ),
                const SizedBox(height: 10),

                // Vector 2: Centrality
                _buildVectorCard(
                  title: 'Graph Centrality Score',
                  icon: Icons.hub,
                  score: '94/100',
                  badgeText: 'Critical',
                  badgeColor: const Color(0xFF45000E).withOpacity(0.12),
                  badgeTextColor: const Color(0xFF45000E),
                  progress: 0.94,
                  desc: 'High-betweenness mule relay node serving as dynamic aggregator linking 6 confirmed fraud syndicate end-points.',
                  detail1: 'Degree centrality: 0.942',
                  detail2: '6 flagged mule nodes',
                  isDetail2Alert: true,
                ),
                const SizedBox(height: 10),

                // Vector 3: Temporal
                _buildVectorCard(
                  title: 'Temporal Anomaly',
                  icon: Icons.schedule,
                  score: '81/100',
                  badgeText: 'High',
                  badgeColor: const Color(0xFFFFDAD6),
                  badgeTextColor: const Color(0xFFBA1A1A),
                  progress: 0.81,
                  desc: 'Sudden burst of multi-tier transactions at 03:14 AM IST immediately following a continuous 90-day dormant period.',
                  detail1: '90d silent duration',
                  detail2: 'Burst: ₹4,82,000',
                ),
                const SizedBox(height: 10),

                // Vector 4: Device & IP
                _buildVectorCard(
                  title: 'Device & IP Reputation',
                  icon: Icons.devices,
                  score: '72/100',
                  badgeText: 'Moderate',
                  badgeColor: const Color(0xFFDCE9FF),
                  badgeTextColor: const Color(0xFF0F1E36),
                  progress: 0.72,
                  desc: 'Concurrent authorizations from sandboxed Android emulator spaces utilizing residential proxies and spoofed SIM IMEIs.',
                  detail1: 'Host: AS45820',
                  detail2: 'Clone space app ID',
                ),
                const SizedBox(height: 16),

                // Network Sub-Layer Mini Graph Card
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(12),
                    boxShadow: [
                      BoxShadow(
                        color: const Color(0xFF0B1C30).withOpacity(0.03),
                        blurRadius: 10,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: const [
                          Row(
                            children: [
                              Icon(Icons.share, size: 18, color: Color(0xFF0F1E36)),
                              SizedBox(width: 8),
                              Text(
                                'Sub-Graph Trace (Hop 1–3)',
                                style: TextStyle(
                                  fontFamily: 'Space Grotesk',
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF0B1C30),
                                ),
                              ),
                            ],
                          ),
                          Text(
                            'LIVE TRACE ACTIVE',
                            style: TextStyle(
                              fontFamily: 'JetBrains Mono',
                              fontSize: 9,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFF006C4A),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Container(
                        height: 110,
                        width: double.infinity,
                        decoration: BoxDecoration(
                          color: const Color(0xFFEFF4FF),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: CustomPaint(
                          painter: _MiniGraphPainter(),
                        ),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: const [
                          Text(
                            'Propagation: 0.42 sec/hop',
                            style: TextStyle(
                              fontFamily: 'JetBrains Mono',
                              fontSize: 10,
                              color: Color(0xFF75777E),
                            ),
                          ),
                          Text(
                            'Cluster: Mumbai-DL-East',
                            style: TextStyle(
                              fontFamily: 'JetBrains Mono',
                              fontSize: 10,
                              color: Color(0xFF75777E),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 24),
              ],
            ),
          ),

          // Floating Enforcement Bar
          Positioned(
            left: 16,
            right: 16,
            bottom: 16,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: Colors.white.withOpacity(0.95),
                borderRadius: BorderRadius.circular(12),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFF0B1C30).withOpacity(0.12),
                    blurRadius: 16,
                    offset: const Offset(0, 4),
                  ),
                ],
              ),
              child: Row(
                children: [
                  Container(
                    width: 38,
                    height: 38,
                    decoration: const BoxDecoration(
                      color: Color(0xFFFFDAD6),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.shield_outlined, color: Color(0xFFBA1A1A), size: 20),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: const [
                        Text(
                          'IMMEDIATE ACTION RECOMMENDED',
                          style: TextStyle(
                            fontFamily: 'JetBrains Mono',
                            fontSize: 8,
                            fontWeight: FontWeight.w800,
                            color: Color(0xFFBA1A1A),
                          ),
                        ),
                        Text(
                          'Freeze Payout & Flag NPCI',
                          style: TextStyle(
                            fontFamily: 'Space Grotesk',
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF0B1C30),
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: _showFreezeModal,
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0F1E36), foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), padding: const EdgeInsets.symmetric(vertical: 14)),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    ),
                    child: Text(
                      _isFrozen ? 'Frozen' : 'Execute Freeze',
                      style: const TextStyle(
                        fontFamily: 'Space Grotesk',
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildNavTab(int index, String title, VoidCallback? onTap) {
    final isSelected = _activeTabIndex == index;
    return Expanded(
      child: GestureDetector(
        onTap: () {
          setState(() => _activeTabIndex = index);
          if (onTap != null) onTap();
        },
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 6),
          decoration: BoxDecoration(
            color: isSelected ? Colors.white : Colors.transparent,
            borderRadius: BorderRadius.circular(12),
            boxShadow: isSelected
                ? [
                    BoxShadow(
                      color: const Color(0xFF0B1C30).withOpacity(0.04),
                      blurRadius: 4,
                      offset: const Offset(0, 1),
                    ),
                  ]
                : null,
          ),
          child: Text(
            title,
            textAlign: TextAlign.center,
            style: TextStyle(
              fontFamily: 'Hanken Grotesk',
              fontSize: 12,
              fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
              color: isSelected ? const Color(0xFF0B1C30) : const Color(0xFF75777E),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildVectorCard({
    required String title,
    required IconData icon,
    required String score,
    required String badgeText,
    required Color badgeColor,
    required Color badgeTextColor,
    required double progress,
    required String desc,
    required String detail1,
    required String detail2,
    bool isDetail2Alert = false,
  }) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        boxShadow: [
          BoxShadow(
            color: const Color(0xFF0B1C30).withOpacity(0.02),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      color: const Color(0xFFEFF4FF),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Icon(icon, size: 16, color: const Color(0xFF0F1E36)),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    title,
                    style: const TextStyle(
                      fontFamily: 'Space Grotesk',
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF0B1C30),
                    ),
                  ),
                ],
              ),
              Row(
                children: [
                  Text(
                    score,
                    style: const TextStyle(
                      fontFamily: 'JetBrains Mono',
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFFBA1A1A),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: badgeColor,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      badgeText.toUpperCase(),
                      style: TextStyle(
                        fontFamily: 'JetBrains Mono',
                        fontSize: 9,
                        fontWeight: FontWeight.w700,
                        color: badgeTextColor,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(12),
            child: LinearProgressIndicator(
              value: progress,
              backgroundColor: const Color(0xFFEFF4FF),
              valueColor: AlwaysStoppedAnimation<Color>(
                progress > 0.8 ? const Color(0xFFBA1A1A) : const Color(0xFF75777E),
              ),
              minHeight: 5,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            desc,
            style: const TextStyle(
              fontFamily: 'Hanken Grotesk',
              fontSize: 11,
              color: Color(0xFF44474D),
              height: 1.3,
            ),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Text(
                detail1,
                style: const TextStyle(
                  fontFamily: 'JetBrains Mono',
                  fontSize: 10,
                  color: Color(0xFF75777E),
                ),
              ),
              const SizedBox(width: 16),
              Text(
                detail2,
                style: TextStyle(
                  fontFamily: 'JetBrains Mono',
                  fontSize: 10,
                  fontWeight: isDetail2Alert ? FontWeight.w700 : FontWeight.w400,
                  color: isDetail2Alert ? const Color(0xFFBA1A1A) : const Color(0xFF75777E),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _GaugePainter extends CustomPainter {
  final double score;
  _GaugePainter({required this.score});

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = (size.width - 20) / 2;

    final bgPaint = Paint()
      ..color = const Color(0xFFEFF4FF)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 10
      ..strokeCap = StrokeCap.round;

    final activePaint = Paint()
      ..color = const Color(0xFFBA1A1A)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 10
      ..strokeCap = StrokeCap.round;

    // Draw 240 degree arc from 150 deg to 390 deg
    const startAngle = 150 * (pi / 180);
    const sweepAngle = 240 * (pi / 180);

    canvas.drawArc(
      Rect.fromCircle(center: center, radius: radius),
      startAngle,
      sweepAngle,
      false,
      bgPaint,
    );

    canvas.drawArc(
      Rect.fromCircle(center: center, radius: radius),
      startAngle,
      sweepAngle * (score / 100),
      false,
      activePaint,
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => true;
}

class _MiniGraphPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final paintLine = Paint()
      ..color = const Color(0xFFBA1A1A)
      ..strokeWidth = 2;

    final paintDotted = Paint()
      ..color = const Color(0xFFC5C6CE)
      ..strokeWidth = 2
      ..style = PaintingStyle.stroke;

    final n1 = Offset(30, size.height / 2);
    final n2 = Offset(size.width * 0.35, size.height / 2);
    final n3a = Offset(size.width * 0.65, 25);
    final n3b = Offset(size.width * 0.65, size.height - 25);
    final n4 = Offset(size.width - 30, size.height / 2);

    // Draw lines
    canvas.drawLine(n1, n2, paintDotted);
    canvas.drawLine(n2, n3a, paintLine);
    canvas.drawLine(n2, n3b, paintLine);
    canvas.drawLine(n3a, n4, paintLine);
    canvas.drawLine(n3b, n4, paintLine);

    // Draw nodes
    void drawNode(Offset pos, Color color, double r, String label) {
      canvas.drawCircle(pos, r, Paint()..color = color);
      final textSpan = TextSpan(
        text: label,
        style: TextStyle(
          color: color == const Color(0xFF0F1E36) ? Colors.white : color,
          fontSize: 8,
          fontFamily: 'JetBrains Mono',
          fontWeight: FontWeight.bold,
        ),
      );
      final textPainter = TextPainter(text: textSpan, textDirection: TextDirection.ltr);
      textPainter.layout();
      textPainter.paint(canvas, Offset(pos.dx - textPainter.width / 2, pos.dy + r + 2));
    }

    drawNode(n1, const Color(0xFF006C4A), 9, 'Victim');
    drawNode(n2, const Color(0xFF0F1E36), 11, 'user123');
    drawNode(n3a, const Color(0xFFBA1A1A), 8, 'Mule#4B');
    drawNode(n3b, const Color(0xFFBA1A1A), 8, 'Mule#9A');
    drawNode(n4, const Color(0xFF45000E), 11, 'Syndicate');
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
