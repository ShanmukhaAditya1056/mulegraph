import 'package:flutter/material.dart';

class MoneyFlowScreen extends StatelessWidget {
  const MoneyFlowScreen({super.key});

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
          'Money Flow Trace',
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
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: const Color(0xFFEFF4FF),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFFD3E4FE)),
            ),
            child: Row(
              children: [
                const Icon(Icons.alt_route, color: Color(0xFF0F1E36)),
                const SizedBox(width: 12),
                const Expanded(
                  child: Text(
                    'Tracking ₹4,50,000 from Victim Account to Final Destination Nodes.',
                    style: TextStyle(
                      fontFamily: 'Hanken Grotesk',
                      fontSize: 14,
                      color: Color(0xFF0B1C30),
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 32),
          _buildFlowStep('Layer 1 (Source)', 'Victim Acc: 9382***', '₹4,50,000', true),
          _buildFlowConnector('₹4,50,000 via IMPS'),
          _buildFlowStep('Layer 2 (Pass-through)', 'Mule Node 1: deep@ybl', '₹4,50,000', false),
          _buildFlowConnector('Split: ₹2,00,000 and ₹2,50,000'),
          Row(
            children: [
              Expanded(child: _buildFlowStep('Layer 3A', 'Mule 2', '₹2,00,000', false)),
              const SizedBox(width: 16),
              Expanded(child: _buildFlowStep('Layer 3B', 'Mule 3', '₹2,50,000', false)),
            ],
          ),
          _buildFlowConnector('Consolidated via Crypto P2P'),
          _buildFlowStep('Layer 4 (Sink)', 'Offshore Exchange', 'Crypto Equivalent', true, isEnd: true),
        ],
      ),
    );
  }

  Widget _buildFlowStep(String layer, String detail, String amount, bool isPrimary, {bool isEnd = false}) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: isPrimary ? (isEnd ? const Color(0xFFFFDAD6) : const Color(0xFF0F1E36)) : Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: isPrimary ? Colors.transparent : const Color(0xFFDCE9FF)),
      ),
      child: Column(
        children: [
          Text(
            layer,
            style: TextStyle(
              fontFamily: 'JetBrains Mono',
              fontSize: 10,
              fontWeight: FontWeight.w700,
              color: isPrimary ? (isEnd ? const Color(0xFFBA1A1A) : const Color(0xFF82F5C1)) : const Color(0xFF75777E),
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 8),
          Text(
            detail,
            style: TextStyle(
              fontFamily: 'Space Grotesk',
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: isPrimary ? (isEnd ? const Color(0xFFBA1A1A) : Colors.white) : const Color(0xFF0B1C30),
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 4),
          Text(
            amount,
            style: TextStyle(
              fontFamily: 'Hanken Grotesk',
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: isPrimary ? (isEnd ? const Color(0xFFBA1A1A) : Colors.white70) : const Color(0xFF44474D),
            ),
            textAlign: TextAlign.center,
          ),
        ],
      ),
    );
  }

  Widget _buildFlowConnector(String label) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8.0),
      child: Column(
        children: [
          Container(width: 2, height: 20, color: const Color(0xFFDCE9FF)),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            decoration: BoxDecoration(
              color: const Color(0xFFF8F9FF),
              border: Border.all(color: const Color(0xFFDCE9FF)),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Text(
              label,
              style: const TextStyle(
                fontFamily: 'JetBrains Mono',
                fontSize: 10,
                color: Color(0xFF75777E),
              ),
            ),
          ),
          Container(width: 2, height: 20, color: const Color(0xFFDCE9FF)),
          const Icon(Icons.arrow_downward, size: 16, color: Color(0xFFDCE9FF)),
        ],
      ),
    );
  }
}
