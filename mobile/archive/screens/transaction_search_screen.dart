import 'package:flutter/material.dart';

class TransactionSearchScreen extends StatefulWidget {
  const TransactionSearchScreen({super.key});

  @override
  State<TransactionSearchScreen> createState() => _TransactionSearchScreenState();
}

class _TransactionSearchScreenState extends State<TransactionSearchScreen> {
  final TextEditingController _searchController = TextEditingController();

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
          'Transaction Search',
          style: TextStyle(
            fontFamily: 'Space Grotesk',
            fontSize: 18,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0B1C30),
          ),
        ),
      ),
      body: Column(
        children: [
          Container(
            color: Colors.white,
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                // Search Input
                Container(
                  decoration: BoxDecoration(
                    color: const Color(0xFFEFF4FF),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFD3E4FE)),
                  ),
                  child: TextField(
                    controller: _searchController,
                    style: const TextStyle(
                      fontFamily: 'JetBrains Mono',
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF0B1C30),
                    ),
                    decoration: InputDecoration(
                      hintText: 'Enter 12-digit UPI Ref No or Txn Hash',
                      hintStyle: const TextStyle(color: Color(0xFF75777E), fontSize: 13),
                      prefixIcon: const Icon(Icons.search, size: 20, color: Color(0xFF44474D)),
                      suffixIcon: IconButton(
                        icon: const Icon(Icons.filter_list, size: 20, color: Color(0xFF006C4A)),
                        onPressed: () {},
                      ),
                      border: InputBorder.none,
                      contentPadding: const EdgeInsets.symmetric(vertical: 14),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _buildChip('Last 24 Hours', true),
                      const SizedBox(width: 8),
                      _buildChip('> ₹50,000', false),
                      const SizedBox(width: 8),
                      _buildChip('High Risk Only', false),
                      const SizedBox(width: 8),
                      _buildChip('Cross-Border', false),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                const Text(
                  'RECENT FLAGS',
                  style: TextStyle(
                    fontFamily: 'JetBrains Mono',
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF75777E),
                    letterSpacing: 0.5,
                  ),
                ),
                const SizedBox(height: 12),
                _buildTxnItem('UPI/329481928371', '₹45,000', 'Suspicious node link', true),
                _buildTxnItem('IMPS/092817263', '₹2,50,000', 'Velocity limit breach', true),
                _buildTxnItem('UPI/112938475638', '₹1,200', 'Clear', false),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildChip(String label, bool isSelected) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: isSelected ? const Color(0xFF0F1E36) : Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: isSelected ? const Color(0xFF0F1E36) : const Color(0xFFDCE9FF)),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontFamily: 'Hanken Grotesk',
          fontSize: 12,
          fontWeight: isSelected ? FontWeight.w700 : FontWeight.w600,
          color: isSelected ? Colors.white : const Color(0xFF44474D),
        ),
      ),
    );
  }

  Widget _buildTxnItem(String id, String amount, String reason, bool isAlert) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFDCE9FF)),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                id,
                style: const TextStyle(
                  fontFamily: 'JetBrains Mono',
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF0B1C30),
                ),
              ),
              const SizedBox(height: 4),
              Row(
                children: [
                  Icon(
                    isAlert ? Icons.warning_amber_rounded : Icons.check_circle_outline,
                    size: 14,
                    color: isAlert ? const Color(0xFFBA1A1A) : const Color(0xFF006C4A),
                  ),
                  const SizedBox(width: 4),
                  Text(
                    reason,
                    style: TextStyle(
                      fontFamily: 'Hanken Grotesk',
                      fontSize: 12,
                      color: isAlert ? const Color(0xFFBA1A1A) : const Color(0xFF006C4A),
                    ),
                  ),
                ],
              ),
            ],
          ),
          Text(
            amount,
            style: const TextStyle(
              fontFamily: 'Space Grotesk',
              fontSize: 16,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0F1E36),
            ),
          ),
        ],
      ),
    );
  }
}
