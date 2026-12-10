import 'package:flutter/material.dart';
import '../theme.dart';
import 'graph_screen.dart';
import 'transaction_timeline_screen.dart';

class AnalysisDetailsScreen extends StatefulWidget {
  const AnalysisDetailsScreen({super.key});

  @override
  State<AnalysisDetailsScreen> createState() => _AnalysisDetailsScreenState();
}

class _AnalysisDetailsScreenState extends State<AnalysisDetailsScreen> {
  bool _npciRestraintActive = true;
  int _activeNavIndex = 1; // "Details"
  int _activeHeaderTab = 0; // "Telemetry"
  bool _isFreezing = false;
  bool _isFrozen = false;

  void _triggerFreeze() async {
    setState(() => _isFreezing = true);
    await Future.delayed(const Duration(milliseconds: 900));
    if (!mounted) return;
    setState(() {
      _isFreezing = false;
      _isFrozen = true;
    });
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Account 1c6ddoeb frozen across NPCI & banking rails'),
        backgroundColor: Color(0xFF006C4A),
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
          icon: const Icon(Icons.arrow_back, color: Color(0xFF0B1C30)),
          onPressed: () => Navigator.pop(context),
        ),
        title: const Text(
          'Analysis Details',
          style: TextStyle(
            fontFamily: 'Space Grotesk',
            fontSize: 18,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0B1C30),
          ),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.ios_share, size: 20, color: Color(0xFF44474D)),
            onPressed: () {},
          ),
          IconButton(
            icon: const Icon(Icons.more_vert, size: 20, color: Color(0xFF44474D)),
            onPressed: () {},
          ),
          const SizedBox(width: 8),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(48),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
            color: Colors.white,
            child: Container(
              padding: const EdgeInsets.all(3),
              decoration: BoxDecoration(
                color: const Color(0xFFEFF4FF),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                children: [
                  _buildSubTab(0, 'Telemetry'),
                  _buildSubTab(1, 'Mule Hops'),
                  _buildSubTab(2, 'Evidence'),
                ],
              ),
            ),
          ),
        ),
      ),
      body: Stack(
        children: [
          SingleChildScrollView(
            padding: const EdgeInsets.only(left: 16, right: 16, top: 16, bottom: 120),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Entity Summary Card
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
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 44,
                                height: 44,
                                decoration: BoxDecoration(
                                  color: const Color(0xFF0F1E36),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                alignment: Alignment.center,
                                child: const Text(
                                  'S',
                                  style: TextStyle(
                                    fontFamily: 'Space Grotesk',
                                    fontSize: 20,
                                    fontWeight: FontWeight.w700,
                                    color: Colors.white,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 12),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      const Text(
                                        '1c6ddoeb',
                                        style: TextStyle(
                                          fontFamily: 'Space Grotesk',
                                          fontSize: 16,
                                          fontWeight: FontWeight.w700,
                                          color: Color(0xFF0B1C30),
                                        ),
                                      ),
                                      const SizedBox(width: 6),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                        decoration: BoxDecoration(
                                          color: const Color(0xFFFFDAD6),
                                          borderRadius: BorderRadius.circular(12),
                                        ),
                                        child: const Text(
                                          '89% High',
                                          style: TextStyle(
                                            fontFamily: 'JetBrains Mono',
                                            fontSize: 9,
                                            fontWeight: FontWeight.w700,
                                            color: Color(0xFFBA1A1A),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 3),
                                  Row(
                                    children: const [
                                      Icon(Icons.circle, size: 6, color: Color(0xFFBA1A1A)),
                                      SizedBox(width: 4),
                                      Text(
                                        'Dormant Account Activated • 3 Hops',
                                        style: TextStyle(
                                          fontFamily: 'Hanken Grotesk',
                                          fontSize: 11,
                                          color: Color(0xFF44474D),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ],
                          ),
                          IconButton(
                            icon: const Icon(Icons.content_copy, size: 18, color: Color(0xFF75777E)),
                            onPressed: () {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(content: Text('Node ID copied to clipboard')),
                              );
                            },
                          ),
                        ],
                      ),
                      const SizedBox(height: 16),

                      // Quick Telemetry Row
                      Row(
                        children: [
                          Expanded(
                            child: _buildTelemetryMetric('MULE SCORE', '89', '/100', const Color(0xFFBA1A1A)),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _buildTelemetryMetric('FLOW VELOCITY', '₹4.5L', '/12m', const Color(0xFF0B1C30)),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _buildTelemetryMetric('FAN-OUT NODES', '6', ' Linked', const Color(0xFF0B1C30), isExtraRed: true),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),

                // In-Page Tab Navigation (Overview, Details, Network, Timeline)
                Container(
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEFF4FF),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    children: [
                      _buildInPageTab(0, 'Overview', () => Navigator.pop(context)),
                      _buildInPageTab(1, 'Details', null),
                      _buildInPageTab(2, 'Network', () {
                        Navigator.push(context, MaterialPageRoute(builder: (c) => const GraphScreen()));
                      }),
                      _buildInPageTab(3, 'Timeline', () {
                        Navigator.push(context, MaterialPageRoute(builder: (c) => const TransactionTimelineScreen()));
                      }),
                    ],
                  ),
                ),
                const SizedBox(height: 20),

                // SECTION 1: Flagged Mapped Accounts
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Row(
                      children: [
                        Icon(Icons.account_balance, size: 18, color: Color(0xFFBA1A1A)),
                        SizedBox(width: 6),
                        Text(
                          'Flagged Mapped Accounts',
                          style: TextStyle(
                            fontFamily: 'Space Grotesk',
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF0B1C30),
                          ),
                        ),
                      ],
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFFD3E4FE),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Text(
                        '2 CRITICAL',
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
                const SizedBox(height: 10),

                // Account 1: HDFC Bank
                Container(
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
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 36,
                                height: 36,
                                decoration: BoxDecoration(
                                  color: const Color(0xFFEFF4FF),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: const Icon(Icons.assured_workload, size: 20, color: Color(0xFF0F1E36)),
                              ),
                              const SizedBox(width: 10),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: const [
                                  Row(
                                    children: [
                                      Text(
                                        'HDFC Bank',
                                        style: TextStyle(
                                          fontFamily: 'Space Grotesk',
                                          fontSize: 14,
                                          fontWeight: FontWeight.w700,
                                          color: Color(0xFF0B1C30),
                                        ),
                                      ),
                                      SizedBox(width: 4),
                                      Text(
                                        '• A/c ...8812',
                                        style: TextStyle(
                                          fontFamily: 'JetBrains Mono',
                                          fontSize: 12,
                                          color: Color(0xFF75777E),
                                        ),
                                      ),
                                    ],
                                  ),
                                  SizedBox(height: 2),
                                  Text(
                                    'Holder: Sunil V. (Proxy)',
                                    style: TextStyle(
                                      fontFamily: 'Hanken Grotesk',
                                      fontSize: 11,
                                      color: Color(0xFF44474D),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFDAD6),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Text(
                              'Risk: 88/100',
                              style: TextStyle(
                                fontFamily: 'JetBrains Mono',
                                fontSize: 10,
                                fontWeight: FontWeight.w700,
                                color: Color(0xFFBA1A1A),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: const [
                          Row(
                            children: [
                              Icon(Icons.circle, size: 6, color: Color(0xFFBA1A1A)),
                              SizedBox(width: 4),
                              Text(
                                'Recommended for Freeze',
                                style: TextStyle(
                                  fontFamily: 'JetBrains Mono',
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFFBA1A1A),
                                ),
                              ),
                            ],
                          ),
                          Text(
                            'KYC Tier 1 (Unverified)',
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
                const SizedBox(height: 10),

                // Account 2: Paytm Payments
                Container(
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
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 36,
                                height: 36,
                                decoration: BoxDecoration(
                                  color: const Color(0xFFDCE9FF),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: const Icon(Icons.qr_code_2, size: 20, color: Color(0xFF0F1E36)),
                              ),
                              const SizedBox(width: 10),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      const Text(
                                        'Paytm Payments',
                                        style: TextStyle(
                                          fontFamily: 'Space Grotesk',
                                          fontSize: 14,
                                          fontWeight: FontWeight.w700,
                                          color: Color(0xFF0B1C30),
                                        ),
                                      ),
                                      const SizedBox(width: 4),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                                        decoration: BoxDecoration(
                                          color: const Color(0xFFFFDAD6),
                                          borderRadius: BorderRadius.circular(12),
                                        ),
                                        child: const Text(
                                          'MULE NODE',
                                          style: TextStyle(
                                            fontFamily: 'JetBrains Mono',
                                            fontSize: 8,
                                            fontWeight: FontWeight.w800,
                                            color: Color(0xFFBA1A1A),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 2),
                                  const Text(
                                    'deep155@paytm',
                                    style: TextStyle(
                                      fontFamily: 'JetBrains Mono',
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                      color: Color(0xFF0B1C30),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: const Color(0xFFBA1A1A),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Row(
                              children: [
                                Icon(Icons.bolt, size: 12, color: Colors.white),
                                SizedBox(width: 2),
                                Text(
                                  'Velocity Spike',
                                  style: TextStyle(
                                    fontFamily: 'JetBrains Mono',
                                    fontSize: 9,
                                    fontWeight: FontWeight.w700,
                                    color: Colors.white,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEFF4FF),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: const [
                            Row(
                              children: [
                                Icon(Icons.trending_up, size: 16, color: Color(0xFFBA1A1A)),
                                SizedBox(width: 6),
                                Text(
                                  'Aggregated Inflow Velocity',
                                  style: TextStyle(
                                    fontFamily: 'Hanken Grotesk',
                                    fontSize: 12,
                                    color: Color(0xFF0B1C30),
                                  ),
                                ),
                              ],
                            ),
                            Text(
                              '₹4,50,000 / 12m',
                              style: TextStyle(
                                fontFamily: 'JetBrains Mono',
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color: Color(0xFF0B1C30),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),

                // SECTION 2: Synthetic ID & KYC Anomalies
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: const [
                    Row(
                      children: [
                        Icon(Icons.fingerprint, size: 18, color: Color(0xFF45000E)),
                        SizedBox(width: 6),
                        Text(
                          'Synthetic ID & KYC Anomalies',
                          style: TextStyle(
                            fontFamily: 'Space Grotesk',
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF0B1C30),
                          ),
                        ),
                      ],
                    ),
                    Text(
                      '3 Signals Flagged',
                      style: TextStyle(
                        fontFamily: 'JetBrains Mono',
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFFBA1A1A),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),

                Container(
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
                    children: [
                      // Item 1: PAN Mismatch
                      _buildAnomalyItem(
                        icon: Icons.badge_outlined,
                        iconColor: const Color(0xFFBA1A1A),
                        title: 'PAN Mismatch Detected',
                        badgeText: '42% Variance',
                        badgeColor: const Color(0xFFFFDAD6),
                        desc: 'Algorithmic OCR scanned identity profile does not conform to NSDL core records. Name phonetic deviation > 0.61.',
                      ),
                      const Divider(height: 20, color: Color(0xFFEFF4FF)),

                      // Item 2: Multi-SIM
                      _buildAnomalyItem(
                        icon: Icons.sim_card_download_outlined,
                        iconColor: const Color(0xFF0F1E36),
                        title: 'Multi-SIM Hardware Bound',
                        badgeText: '4 Profiles',
                        badgeColor: const Color(0xFFDCE9FF),
                        desc: 'Device Fingerprint: 4 active telecom IMSIs multiplexed on single handset IMEI ending ...7192.',
                      ),
                      const Divider(height: 20, color: Color(0xFFEFF4FF)),

                      // Item 3: Geolocation Jump
                      _buildAnomalyItem(
                        icon: Icons.location_on_outlined,
                        iconColor: const Color(0xFFBA1A1A),
                        title: 'Impossible Geolocation Jump',
                        badgeText: 'CRITICAL',
                        badgeColor: const Color(0xFFFFDAD6),
                        desc: 'UPI IP packets originated 1,200 km apart within 18 minutes: Cyberabad → Surat (Δt = 18m 22s).',
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),

                // SECTION 3: Regulatory Enforcement Tokens
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: const [
                    Row(
                      children: [
                        Icon(Icons.policy_outlined, size: 18, color: Color(0xFF000412)),
                        SizedBox(width: 6),
                        Text(
                          'Regulatory Enforcement Tokens',
                          style: TextStyle(
                            fontFamily: 'Space Grotesk',
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF0B1C30),
                          ),
                        ),
                      ],
                    ),
                    Text(
                      'LEGAL READINESS',
                      style: TextStyle(
                        fontFamily: 'JetBrains Mono',
                        fontSize: 9,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFF006C4A),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),

                Container(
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
                    children: [
                      // CrPC Draft Item
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 36,
                                height: 36,
                                decoration: BoxDecoration(
                                  color: const Color(0xFFEFF4FF),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: const Icon(Icons.description_outlined, size: 18, color: Color(0xFF0B1C30)),
                              ),
                              const SizedBox(width: 10),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: const [
                                  Text(
                                    'Section 102 CrPC Notice',
                                    style: TextStyle(
                                      fontFamily: 'Space Grotesk',
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFF0B1C30),
                                    ),
                                  ),
                                  Text(
                                    'Pre-drafted asset restraint warrant token ready',
                                    style: TextStyle(
                                      fontFamily: 'Hanken Grotesk',
                                      fontSize: 11,
                                      color: Color(0xFF44474D),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              backgroundColor: const Color(0xFFDCE9FF),
                              side: BorderSide.none,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            onPressed: () {},
                            child: const Row(
                              children: [
                                Text(
                                  'Inspect',
                                  style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 11, fontWeight: FontWeight.w600, color: Color(0xFF0B1C30)),
                                ),
                                Icon(Icons.chevron_right, size: 14, color: Color(0xFF0B1C30)),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // NPCI Debit Restraint Toggle
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEFF4FF),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const Row(
                              children: [
                                Icon(Icons.sync, size: 20, color: Color(0xFF006C4A)),
                                SizedBox(width: 8),
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'NPCI Debit Restraint Trigger',
                                      style: TextStyle(
                                        fontFamily: 'Hanken Grotesk',
                                        fontSize: 12,
                                        fontWeight: FontWeight.w700,
                                        color: Color(0xFF0B1C30),
                                      ),
                                    ),
                                    Text(
                                      'Syncs real-time with Indian Cyber Crime Coordination Centre',
                                      style: TextStyle(
                                        fontFamily: 'Hanken Grotesk',
                                        fontSize: 10,
                                        color: Color(0xFF44474D),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                            Switch(
                              value: _npciRestraintActive,
                              activeColor: const Color(0xFF006C4A),
                              onChanged: (val) => setState(() => _npciRestraintActive = val),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Action Bar
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0F1E36), foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), padding: const EdgeInsets.symmetric(vertical: 14)).withOpacity(0.85),
                          foregroundColor: const Color(0xFF0B1C30),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          elevation: 0,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                        ),
                        onPressed: () {},
                        icon: const Icon(Icons.download_for_offline_outlined, size: 16),
                        label: const Text(
                          'Export Dossier PDF',
                          style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 13, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0F1E36), foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), padding: const EdgeInsets.symmetric(vertical: 14)) : const Color(0xFFBA1A1A),
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          elevation: 0,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                        ),
                        onPressed: _isFreezing ? null : _triggerFreeze,
                        icon: Icon(_isFrozen ? Icons.check : Icons.lock, size: 16),
                        label: Text(
                          _isFrozen ? 'Frozen' : 'Freeze Account',
                          style: const TextStyle(fontFamily: 'Space Grotesk', fontSize: 13, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),

          // Fixed Bottom Enforcement Footer
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              decoration: BoxDecoration(
                color: Colors.white.withOpacity(0.95),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFF0B1C30).withOpacity(0.06),
                    blurRadius: 10,
                    offset: const Offset(0, -2),
                  ),
                ],
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: const [
                      Row(
                        children: [
                          Icon(Icons.circle, size: 8, color: Color(0xFFBA1A1A)),
                          SizedBox(width: 4),
                          Text(
                            'RISK LEVEL 94%',
                            style: TextStyle(
                              fontFamily: 'JetBrains Mono',
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              color: Color(0xFFBA1A1A),
                            ),
                          ),
                        ],
                      ),
                      SizedBox(height: 2),
                      Text(
                        'Mule Flag Confirmed',
                        style: TextStyle(
                          fontFamily: 'JetBrains Mono',
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: Color(0xFF0B1C30),
                        ),
                      ),
                    ],
                  ),
                  Row(
                    children: [
                      OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          side: const BorderSide(color: Color(0xFFD3E4FE)),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        ),
                        onPressed: () {},
                        child: const Text(
                          'Hold 1h',
                          style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 13, color: Color(0xFF44474D)),
                        ),
                      ),
                      const SizedBox(width: 8),
                      ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0F1E36), foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), padding: const EdgeInsets.symmetric(vertical: 14)) : const Color(0xFFBA1A1A),
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        ),
                        onPressed: _isFreezing ? null : _triggerFreeze,
                        icon: Icon(_isFrozen ? Icons.check : Icons.gavel, size: 16),
                        label: Text(
                          _isFrozen ? 'Frozen' : 'Freeze Mule',
                          style: const TextStyle(fontFamily: 'Space Grotesk', fontSize: 13, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSubTab(int index, String title) {
    final isSelected = _activeHeaderTab == index;
    return Expanded(
      child: GestureDetector(
        onTap: () {
          setState(() => _activeHeaderTab = index);
          if (index == 1) {
            Navigator.push(context, MaterialPageRoute(builder: (c) => const GraphScreen()));
          }
        },
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 6),
          decoration: BoxDecoration(
            color: isSelected ? const Color(0xFF0F1E36) : Colors.transparent,
            borderRadius: BorderRadius.circular(12),
          ),
          child: Text(
            title,
            textAlign: TextAlign.center,
            style: TextStyle(
              fontFamily: 'Hanken Grotesk',
              fontSize: 12,
              fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
              color: isSelected ? Colors.white : const Color(0xFF44474D),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildInPageTab(int index, String title, VoidCallback? onTap) {
    final isSelected = _activeNavIndex == index;
    return Expanded(
      child: GestureDetector(
        onTap: () {
          setState(() => _activeNavIndex = index);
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

  Widget _buildTelemetryMetric(String label, String value, String sub, Color valColor, {bool isExtraRed = false}) {
    return Container(
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: const Color(0xFFEFF4FF),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(
              fontFamily: 'JetBrains Mono',
              fontSize: 8,
              fontWeight: FontWeight.w700,
              color: Color(0xFF75777E),
            ),
          ),
          const SizedBox(height: 2),
          Text.rich(
            TextSpan(
              children: [
                TextSpan(
                  text: value,
                  style: TextStyle(
                    fontFamily: 'JetBrains Mono',
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: valColor,
                  ),
                ),
                TextSpan(
                  text: sub,
                  style: TextStyle(
                    fontFamily: 'JetBrains Mono',
                    fontSize: 10,
                    fontWeight: isExtraRed ? FontWeight.w700 : FontWeight.w400,
                    color: isExtraRed ? const Color(0xFFBA1A1A) : const Color(0xFF75777E),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildAnomalyItem({
    required IconData icon,
    required Color iconColor,
    required String title,
    required String badgeText,
    required Color badgeColor,
    required String desc,
  }) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 32,
          height: 32,
          decoration: BoxDecoration(
            color: const Color(0xFFEFF4FF),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Icon(icon, size: 18, color: iconColor),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontFamily: 'Space Grotesk',
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF0B1C30),
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: badgeColor,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      badgeText,
                      style: const TextStyle(
                        fontFamily: 'JetBrains Mono',
                        fontSize: 9,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFFBA1A1A),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                desc,
                style: const TextStyle(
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
    );
  }
}
