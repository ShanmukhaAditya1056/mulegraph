import 'package:flutter/material.dart';

class ConnectedAccountsScreen extends StatelessWidget {
  const ConnectedAccountsScreen({super.key});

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
          'Connected Accounts',
          style: TextStyle(
            fontFamily: 'Space Grotesk',
            fontSize: 18,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0B1C30),
          ),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _buildSummaryCard(),
          const SizedBox(height: 24),
          const Text(
            '1st DEGREE CONNECTIONS',
            style: TextStyle(
              fontFamily: 'JetBrains Mono',
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: Color(0xFF75777E),
              letterSpacing: 0.5,
            ),
          ),
          const SizedBox(height: 12),
          _buildConnectionItem('user123@okaxis', 'Axis Bank', 'Frequent transfers (12x/week)', true),
          _buildConnectionItem('payee_99@ybl', 'Yes Bank', 'High volume receiver', true),
          _buildConnectionItem('shop_local@upi', 'Merchant', 'Anomalous merchant payments', false),
          const SizedBox(height: 24),
          const Text(
            '2nd DEGREE CONNECTIONS',
            style: TextStyle(
              fontFamily: 'JetBrains Mono',
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: Color(0xFF75777E),
              letterSpacing: 0.5,
            ),
          ),
          const SizedBox(height: 12),
          _buildConnectionItem('deep155@paytm', 'Paytm Payments', 'Known mule node', true),
          _buildConnectionItem('apex_pay@kotak', 'Kotak Mahindra', 'Velocity threshold breached', true),
        ],
      ),
    );
  }

  Widget _buildSummaryCard() {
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
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceAround,
        children: [
          _buildStat('Direct', '8', const Color(0xFF0B1C30)),
          _buildStat('Indirect', '24', const Color(0xFF44474D)),
          _buildStat('High Risk', '5', const Color(0xFFBA1A1A)),
        ],
      ),
    );
  }

  Widget _buildStat(String label, String value, Color color) {
    return Column(
      children: [
        Text(
          value,
          style: TextStyle(
            fontFamily: 'Space Grotesk',
            fontSize: 24,
            fontWeight: FontWeight.w700,
            color: color,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          label,
          style: const TextStyle(
            fontFamily: 'Hanken Grotesk',
            fontSize: 12,
            color: Color(0xFF75777E),
          ),
        ),
      ],
    );
  }

  Widget _buildConnectionItem(String vpa, String bank, String reason, bool isAlert) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFDCE9FF)),
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: isAlert ? const Color(0xFFFFDAD6) : const Color(0xFFDCE9FF),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Icon(
              Icons.account_tree_outlined,
              color: isAlert ? const Color(0xFFBA1A1A) : const Color(0xFF0F1E36),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  vpa,
                  style: const TextStyle(
                    fontFamily: 'Space Grotesk',
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF0B1C30),
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  '$bank • $reason',
                  style: const TextStyle(
                    fontFamily: 'Hanken Grotesk',
                    fontSize: 12,
                    color: Color(0xFF44474D),
                  ),
                ),
              ],
            ),
          ),
          const Icon(Icons.chevron_right, color: Color(0xFF0B1C30)),
        ],
      ),
    );
  }
}
