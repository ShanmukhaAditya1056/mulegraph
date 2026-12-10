import 'package:flutter/material.dart';

class ThreatMatrixScreen extends StatelessWidget {
  const ThreatMatrixScreen({super.key});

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
          'Alerts & Threat Matrix',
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
          const Text(
            'RISK CLASSIFICATION MATRIX',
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
              color: Colors.white,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFFDCE9FF)),
            ),
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(child: _buildMatrixCell('Critical', '14', const Color(0xFFBA1A1A))),
                    const SizedBox(width: 8),
                    Expanded(child: _buildMatrixCell('High', '42', const Color(0xFFD97706))),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(child: _buildMatrixCell('Medium', '128', const Color(0xFF0F1E36))),
                    const SizedBox(width: 8),
                    Expanded(child: _buildMatrixCell('Low', '391', const Color(0xFF75777E))),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 24),
          const Text(
            'ACTIVE THREAT VECTORS',
            style: TextStyle(
              fontFamily: 'JetBrains Mono',
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: Color(0xFF75777E),
              letterSpacing: 0.5,
            ),
          ),
          const SizedBox(height: 12),
          _buildVectorItem('Velocity Spikes (Offshore)', 0.8),
          _buildVectorItem('Synthetic ID Clusters', 0.65),
          _buildVectorItem('Dormant Activation', 0.45),
          _buildVectorItem('Cross-border Structuring', 0.9),
        ],
      ),
    );
  }

  Widget _buildMatrixCell(String label, String value, Color color) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: color.withOpacity(0.1),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: color.withOpacity(0.3)),
      ),
      child: Column(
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
            style: TextStyle(
              fontFamily: 'JetBrains Mono',
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: color,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildVectorItem(String label, double severity) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFDCE9FF)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                label,
                style: const TextStyle(
                  fontFamily: 'Space Grotesk',
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF0B1C30),
                ),
              ),
              Text(
                '${(severity * 100).toInt()}%',
                style: const TextStyle(
                  fontFamily: 'JetBrains Mono',
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF0B1C30),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          LinearProgressIndicator(
            value: severity,
            backgroundColor: const Color(0xFFEFF4FF),
            valueColor: AlwaysStoppedAnimation<Color>(
              severity > 0.7 ? const Color(0xFFBA1A1A) : (severity > 0.5 ? const Color(0xFFD97706) : const Color(0xFF006C4A)),
            ),
            minHeight: 8,
            borderRadius: BorderRadius.circular(12),
          ),
        ],
      ),
    );
  }
}
