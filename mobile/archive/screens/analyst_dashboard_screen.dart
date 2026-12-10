import 'package:flutter/material.dart';

class AnalystDashboardScreen extends StatelessWidget {
  const AnalystDashboardScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8F9FF),
      appBar: AppBar(
        backgroundColor: const Color(0xFFF8F9FF).withOpacity(0.85),
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        automaticallyImplyLeading: false,
        title: Row(
          children: [
            const Icon(Icons.shield, color: Color(0xFF0F1E36)),
            const SizedBox(width: 8),
            const Text(
              'Analyst Terminal',
              style: TextStyle(
                fontFamily: 'Space Grotesk',
                fontSize: 20,
                fontWeight: FontWeight.w700,
                color: Color(0xFF0B1C30),
                letterSpacing: -0.5,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.notifications_none, color: Color(0xFF0B1C30)),
            onPressed: () {},
          ),
          const CircleAvatar(
            backgroundColor: Color(0xFFEFF4FF),
            radius: 16,
            child: Icon(Icons.person, size: 16, color: Color(0xFF0F1E36)),
          ),
          const SizedBox(width: 16),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // KPI Row
            Row(
              children: [
                Expanded(child: _buildKpiCard('Open Cases', '12', Icons.folder_open)),
                const SizedBox(width: 12),
                Expanded(child: _buildKpiCard('AI Flags', '47', Icons.warning_amber_rounded, isAlert: true)),
              ],
            ),
            const SizedBox(height: 24),

            const Text(
              'PRIORITY QUEUE',
              style: TextStyle(
                fontFamily: 'JetBrains Mono',
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: Color(0xFF75777E),
                letterSpacing: 0.5,
              ),
            ),
            const SizedBox(height: 12),
            _buildQueueItem('Mule Ring Detected', 'Confidence: 94%', 'Cluster MR-409', const Color(0xFFBA1A1A)),
            _buildQueueItem('High Velocity Txn', '₹4,50,000 flagged', 'Acct: 392817263', const Color(0xFFD97706)),
            _buildQueueItem('Dormant Activation', 'Activity after 14m', 'Acct: 992817332', const Color(0xFF0F1E36)),
            
            const SizedBox(height: 24),
            const Text(
              'SYSTEM HEALTH',
              style: TextStyle(
                fontFamily: 'JetBrains Mono',
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: Color(0xFF75777E),
                letterSpacing: 0.5,
              ),
            ),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFF0F1E36),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                children: [
                  _buildHealthRow('Graph Database (Neo4j)', 'Online', true),
                  _buildHealthRow('NPCI API Gateway', 'Online', true),
                  _buildHealthRow('GraphSAGE Model Server', 'Syncing', false),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildKpiCard(String title, String value, IconData icon, {bool isAlert = false}) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFDCE9FF)),
        boxShadow: [
          BoxShadow(
            color: const Color(0xFF0B1C30).withOpacity(0.02),
            blurRadius: 10,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: isAlert ? const Color(0xFFBA1A1A) : const Color(0xFF0F1E36), size: 24),
          const SizedBox(height: 12),
          Text(
            value,
            style: TextStyle(
              fontFamily: 'Space Grotesk',
              fontSize: 28,
              fontWeight: FontWeight.w700,
              color: isAlert ? const Color(0xFFBA1A1A) : const Color(0xFF0B1C30),
            ),
          ),
          const SizedBox(height: 4),
          Text(
            title,
            style: const TextStyle(
              fontFamily: 'Hanken Grotesk',
              fontSize: 13,
              color: Color(0xFF75777E),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildQueueItem(String title, String detail, String entity, Color color) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFDCE9FF)),
        border: Border(left: BorderSide(color: color, width: 4)),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontFamily: 'Space Grotesk',
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF0B1C30),
                ),
              ),
              const SizedBox(height: 4),
              Text(
                detail,
                style: const TextStyle(
                  fontFamily: 'Hanken Grotesk',
                  fontSize: 12,
                  color: Color(0xFF44474D),
                ),
              ),
            ],
          ),
          Text(
            entity,
            style: const TextStyle(
              fontFamily: 'JetBrains Mono',
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: Color(0xFF75777E),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildHealthRow(String service, String status, bool isOnline) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            service,
            style: const TextStyle(
              fontFamily: 'Hanken Grotesk',
              fontSize: 14,
              color: Colors.white70,
            ),
          ),
          Row(
            children: [
              Icon(
                isOnline ? Icons.check_circle : Icons.sync,
                size: 14,
                color: isOnline ? const Color(0xFF82F5C1) : const Color(0xFFFDE047),
              ),
              const SizedBox(width: 6),
              Text(
                status,
                style: TextStyle(
                  fontFamily: 'JetBrains Mono',
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: isOnline ? const Color(0xFF82F5C1) : const Color(0xFFFDE047),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
