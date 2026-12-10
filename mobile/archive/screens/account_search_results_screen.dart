import 'package:flutter/material.dart';

class AccountSearchResultsScreen extends StatelessWidget {
  final String query;

  const AccountSearchResultsScreen({super.key, required this.query});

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
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Search Results',
              style: TextStyle(
                fontFamily: 'Space Grotesk',
                fontSize: 16,
                fontWeight: FontWeight.w700,
                color: Color(0xFF0B1C30),
              ),
            ),
            Text(
              '3 matches for "$query"',
              style: const TextStyle(
                fontFamily: 'Hanken Grotesk',
                fontSize: 12,
                color: Color(0xFF75777E),
              ),
            ),
          ],
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16.0),
        children: [
          _buildResultItem(
            context,
            'user123@okaxis',
            'Axis Bank',
            'Sunil V.',
            92,
            isDanger: true,
          ),
          _buildResultItem(
            context,
            'user1234@okaxis',
            'Axis Bank',
            'Sunil Verma',
            45,
            isDanger: false,
          ),
          _buildResultItem(
            context,
            'user123@ybl',
            'Yes Bank',
            'S. V.',
            88,
            isDanger: true,
          ),
        ],
      ),
    );
  }

  Widget _buildResultItem(
    BuildContext context,
    String vpa,
    String bank,
    String name,
    int score, {
    required bool isDanger,
  }) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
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
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      color: isDanger ? const Color(0xFFFFDAD6) : const Color(0xFFDCE9FF),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Icon(
                      isDanger ? Icons.warning_amber_rounded : Icons.account_balance,
                      color: isDanger ? const Color(0xFFBA1A1A) : const Color(0xFF0F1E36),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Column(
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
                      const SizedBox(height: 2),
                      Text(
                        '$bank • $name',
                        style: const TextStyle(
                          fontFamily: 'Hanken Grotesk',
                          fontSize: 12,
                          color: Color(0xFF44474D),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: isDanger ? const Color(0xFFBA1A1A) : const Color(0xFFEFF4FF),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  'Score: $score',
                  style: TextStyle(
                    fontFamily: 'JetBrains Mono',
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: isDanger ? Colors.white : const Color(0xFF0B1C30),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(
              onPressed: () {
                // Navigate to details
              },
              style: OutlinedButton.styleFrom(
                side: const BorderSide(color: Color(0xFFDCE9FF)),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              child: const Text(
                'View Dossier',
                style: TextStyle(
                  fontFamily: 'Space Grotesk',
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFF0F1E36),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
