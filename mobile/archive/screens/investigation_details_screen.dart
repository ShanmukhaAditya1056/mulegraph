import 'package:flutter/material.dart';

class InvestigationDetailsScreen extends StatelessWidget {
  final String caseNumber;

  const InvestigationDetailsScreen({super.key, required this.caseNumber});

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
        title: Text(
          'Case $caseNumber',
          style: const TextStyle(
            fontFamily: 'Space Grotesk',
            fontSize: 18,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0B1C30),
          ),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0F1E36),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'TOTAL FUNDS TRACED',
                          style: TextStyle(
                            fontFamily: 'JetBrains Mono',
                            fontSize: 10,
                            color: Color(0xFF82F5C1),
                          ),
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          '₹ 12,50,000',
                          style: TextStyle(
                            fontFamily: 'Space Grotesk',
                            fontSize: 24,
                            fontWeight: FontWeight.w700,
                            color: Colors.white,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: const Color(0xFFBA1A1A),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'FUNDS FROZEN',
                          style: TextStyle(
                            fontFamily: 'JetBrains Mono',
                            fontSize: 10,
                            color: Color(0xFFFFDAD6),
                          ),
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          '₹ 8,10,000',
                          style: TextStyle(
                            fontFamily: 'Space Grotesk',
                            fontSize: 24,
                            fontWeight: FontWeight.w700,
                            color: Colors.white,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 24),
            const Text(
              'INVESTIGATION TIMELINE',
              style: TextStyle(
                fontFamily: 'JetBrains Mono',
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: Color(0xFF75777E),
                letterSpacing: 0.5,
              ),
            ),
            const SizedBox(height: 16),
            _buildTimelineItem(
              '102 CrPC Notice Served',
              'Notice dispatched to Axis Bank, HDFC, and Paytm.',
              'Oct 24, 14:30',
              Icons.gavel,
              isCompleted: true,
            ),
            _buildTimelineItem(
              'Mule Ring Discovered',
              'AI detected structural homophily spanning 14 nodes.',
              'Oct 23, 09:15',
              Icons.hub,
              isCompleted: true,
            ),
            _buildTimelineItem(
              'Initial FIR Logged',
              'Victim reported unauthorized debit of ₹4.5L via UPI.',
              'Oct 22, 18:45',
              Icons.report_problem,
              isCompleted: true,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTimelineItem(String title, String desc, String time, IconData icon, {bool isCompleted = false}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 24),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Column(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: isCompleted ? const Color(0xFF0F1E36) : const Color(0xFFDCE9FF),
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, color: isCompleted ? Colors.white : const Color(0xFF0F1E36), size: 20),
              ),
              const SizedBox(height: 8),
              Container(
                width: 2,
                height: 40,
                color: const Color(0xFFDCE9FF),
              ),
            ],
          ),
          const SizedBox(width: 16),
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
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFF0B1C30),
                      ),
                    ),
                    Text(
                      time,
                      style: const TextStyle(
                        fontFamily: 'JetBrains Mono',
                        fontSize: 10,
                        color: Color(0xFF75777E),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  desc,
                  style: const TextStyle(
                    fontFamily: 'Hanken Grotesk',
                    fontSize: 14,
                    color: Color(0xFF44474D),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
