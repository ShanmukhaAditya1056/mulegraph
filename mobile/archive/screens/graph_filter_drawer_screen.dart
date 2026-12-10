import 'package:flutter/material.dart';

class GraphFilterDrawerScreen extends StatefulWidget {
  const GraphFilterDrawerScreen({super.key});

  @override
  State<GraphFilterDrawerScreen> createState() => _GraphFilterDrawerScreenState();
}

class _GraphFilterDrawerScreenState extends State<GraphFilterDrawerScreen> {
  int _hopDistance = 3;
  double _minRiskScore = 50;
  bool _showUpi = true;
  bool _showBankTransfer = true;
  bool _showWallet = false;
  bool _showMerchant = true;
  bool _showSyntheticData = true;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8F9FF).withOpacity(0.85),
      appBar: AppBar(
        backgroundColor: const Color(0xFFF8F9FF).withOpacity(0.85),
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        automaticallyImplyLeading: false,
        title: const Text(
          'Graph Filter & Layering',
          style: TextStyle(
            fontFamily: 'Space Grotesk',
            fontSize: 18,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0B1C30),
          ),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.close, color: Color(0xFF0B1C30)),
            onPressed: () => Navigator.pop(context),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _buildSectionTitle('HOP DISTANCE (DEPTH)'),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  '1 Hop',
                  style: TextStyle(fontFamily: 'JetBrains Mono', fontSize: 12, color: Color(0xFF75777E)),
                ),
                Text(
                  '$_hopDistance Hops',
                  style: const TextStyle(
                    fontFamily: 'Space Grotesk',
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF0F1E36),
                  ),
                ),
                const Text(
                  '5 Hops',
                  style: TextStyle(fontFamily: 'JetBrains Mono', fontSize: 12, color: Color(0xFF75777E)),
                ),
              ],
            ),
            Slider(
              value: _hopDistance.toDouble(),
              min: 1,
              max: 5,
              divisions: 4,
              activeColor: const Color(0xFF006C4A),
              inactiveColor: const Color(0xFFDCE9FF),
              onChanged: (val) => setState(() => _hopDistance = val.toInt()),
            ),
            const Divider(height: 32, color: Color(0xFFEFF4FF)),

            _buildSectionTitle('MINIMUM RISK SCORE THRESHOLD'),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${_minRiskScore.toInt()}',
                  style: const TextStyle(
                    fontFamily: 'Space Grotesk',
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFFBA1A1A),
                  ),
                ),
                const Text(
                  '100',
                  style: TextStyle(fontFamily: 'JetBrains Mono', fontSize: 12, color: Color(0xFF75777E)),
                ),
              ],
            ),
            Slider(
              value: _minRiskScore,
              min: 0,
              max: 100,
              activeColor: const Color(0xFFBA1A1A),
              inactiveColor: const Color(0xFFFFDAD6),
              onChanged: (val) => setState(() => _minRiskScore = val),
            ),
            const Divider(height: 32, color: Color(0xFFEFF4FF)),

            _buildSectionTitle('TRANSACTION RAILS / SOURCES'),
            const SizedBox(height: 12),
            _buildCheckbox('UPI Transactions', _showUpi, (val) => setState(() => _showUpi = val!)),
            _buildCheckbox('Bank Transfers (IMPS/NEFT)', _showBankTransfer, (val) => setState(() => _showBankTransfer = val!)),
            _buildCheckbox('Digital Wallets', _showWallet, (val) => setState(() => _showWallet = val!)),
            _buildCheckbox('Merchant Payment Gateways', _showMerchant, (val) => setState(() => _showMerchant = val!)),
            _buildCheckbox('Synthetic/Test Data', _showSyntheticData, (val) => setState(() => _showSyntheticData = val!)),
          ],
        ),
      ),
      bottomNavigationBar: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Colors.white,
          boxShadow: [
            BoxShadow(
              color: const Color(0xFF0B1C30).withOpacity(0.05),
              blurRadius: 10,
              offset: const Offset(0, -4),
            ),
          ],
        ),
        child: Row(
          children: [
            Expanded(
              child: OutlinedButton(
                onPressed: () {
                  setState(() {
                    _hopDistance = 3;
                    _minRiskScore = 0;
                    _showUpi = true;
                    _showBankTransfer = true;
                    _showWallet = true;
                    _showMerchant = true;
                    _showSyntheticData = true;
                  });
                },
                style: OutlinedButton.styleFrom(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  side: const BorderSide(color: Color(0xFFD3E4FE)),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                child: const Text(
                  'Reset Defaults',
                  style: TextStyle(
                    fontFamily: 'Space Grotesk',
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF0B1C30),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: ElevatedButton(
                onPressed: () => Navigator.pop(context),
                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0F1E36), foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), padding: const EdgeInsets.symmetric(vertical: 14)),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                child: const Text(
                  'Apply Filters',
                  style: TextStyle(
                    fontFamily: 'Space Grotesk',
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSectionTitle(String title) {
    return Text(
      title,
      style: const TextStyle(
        fontFamily: 'JetBrains Mono',
        fontSize: 11,
        fontWeight: FontWeight.w800,
        color: Color(0xFF75777E),
        letterSpacing: 0.5,
      ),
    );
  }

  Widget _buildCheckbox(String title, bool value, Function(bool?) onChanged) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8.0),
      child: Row(
        children: [
          SizedBox(
            width: 24,
            height: 24,
            child: Checkbox(
              value: value,
              onChanged: onChanged,
              activeColor: const Color(0xFF006C4A),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
          ),
          const SizedBox(width: 12),
          Text(
            title,
            style: const TextStyle(
              fontFamily: 'Hanken Grotesk',
              fontSize: 15,
              fontWeight: FontWeight.w600,
              color: Color(0xFF0B1C30),
            ),
          ),
        ],
      ),
    );
  }
}
