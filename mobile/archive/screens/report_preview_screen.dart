import 'package:flutter/material.dart';

class ReportPreviewScreen extends StatelessWidget {
  final String reportId;
  const ReportPreviewScreen({super.key, required this.reportId});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFDCE9FF), // PDF grey/blue background
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F1E36),
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.close, color: Colors.white),
          onPressed: () => Navigator.pop(context),
        ),
        title: Text(
          'Dossier_Draft_$reportId.pdf',
          style: const TextStyle(
            fontFamily: 'JetBrains Mono',
            fontSize: 14,
            color: Colors.white,
          ),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.download, color: Colors.white),
            onPressed: () {},
          ),
        ],
      ),
      body: Center(
        child: Container(
          width: double.infinity,
          margin: const EdgeInsets.all(24),
          padding: const EdgeInsets.all(32),
          decoration: BoxDecoration(
            color: Colors.white,
            boxShadow: [
              BoxShadow(
                color: const Color(0xFF0B1C30).withOpacity(0.1),
                blurRadius: 20,
                offset: const Offset(0, 10),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'MULEGRAPH AI',
                    style: TextStyle(
                      fontFamily: 'Space Grotesk',
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF0B1C30),
                    ),
                  ),
                  Text(
                    'CONFIDENTIAL',
                    style: TextStyle(
                      fontFamily: 'JetBrains Mono',
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: const Color(0xFFBA1A1A),
                    ),
                  ),
                ],
              ),
              const Divider(height: 32, thickness: 2, color: Color(0xFF0B1C30)),
              const Text(
                'SECTION 102 CrPC NOTICE DRAFT',
                style: TextStyle(
                  fontFamily: 'Space Grotesk',
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  decoration: TextDecoration.underline,
                ),
              ),
              const SizedBox(height: 16),
              Text(
                'To,\nThe Nodal Officer,\nAxis Bank Ltd.',
                style: const TextStyle(
                  fontFamily: 'Hanken Grotesk',
                  fontSize: 14,
                  height: 1.5,
                ),
              ),
              const SizedBox(height: 16),
              Text(
                'Sub: Freezing of accounts identified in money laundering network cluster #MR-409.',
                style: const TextStyle(
                  fontFamily: 'Hanken Grotesk',
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  height: 1.5,
                ),
              ),
              const SizedBox(height: 16),
              Text(
                'Sir/Madam,\nDuring the course of investigation using MuleGraph AI, it has come to light that the following accounts are involved in a structured mule ring. Under Sec 102 CrPC, you are hereby directed to debit freeze the following accounts immediately:',
                style: const TextStyle(
                  fontFamily: 'Hanken Grotesk',
                  fontSize: 14,
                  height: 1.5,
                ),
              ),
              // Simulated PDF content
              const Spacer(),
              const Center(
                child: Text(
                  'Page 1 of 4',
                  style: TextStyle(fontFamily: 'JetBrains Mono', fontSize: 10, color: const Color(0xFF0B1C30)54),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
