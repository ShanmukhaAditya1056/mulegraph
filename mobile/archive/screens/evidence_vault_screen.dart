import 'package:flutter/material.dart';
import 'upload_evidence_screen.dart';

class EvidenceVaultScreen extends StatelessWidget {
  final String incidentId;
  const EvidenceVaultScreen({super.key, required this.incidentId});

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
          'Evidence Vault',
          style: TextStyle(
            fontFamily: 'Space Grotesk',
            fontSize: 18,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0B1C30),
          ),
        ),
      ),
      body: GridView.count(
        crossAxisCount: 2,
        padding: const EdgeInsets.all(16),
        crossAxisSpacing: 16,
        mainAxisSpacing: 16,
        children: [
          _buildEvidenceItem('Bank Statement', 'bank_statement.pdf', '1.2 MB', Icons.picture_as_pdf),
          _buildEvidenceItem('FIR Copy', 'fir_draft.pdf', '2.4 MB', Icons.picture_as_pdf),
          _buildEvidenceItem('Txn Screenshot', 'screenshot_1.jpg', '450 KB', Icons.image),
          _buildEvidenceItem('Chat Logs', 'chat_export.csv', '120 KB', Icons.table_chart),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () {
          Navigator.push(
            context,
            MaterialPageRoute(builder: (context) => UploadEvidenceScreen(incidentId: incidentId)),
          );
        },
        backgroundColor: const Color(0xFF0F1E36),
        icon: const Icon(Icons.add, color: Colors.white),
        label: const Text(
          'Upload',
          style: TextStyle(fontFamily: 'Space Grotesk', fontWeight: FontWeight.w700, color: Colors.white),
        ),
      ),
    );
  }

  Widget _buildEvidenceItem(String title, String filename, String size, IconData icon) {
    return Container(
      padding: const EdgeInsets.all(12),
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
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFFEFF4FF),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Icon(icon, color: const Color(0xFF0F1E36), size: 28),
          ),
          const Spacer(),
          Text(
            title,
            style: const TextStyle(
              fontFamily: 'Space Grotesk',
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0B1C30),
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: 4),
          Text(
            '$filename • $size',
            style: const TextStyle(
              fontFamily: 'Hanken Grotesk',
              fontSize: 11,
              color: Color(0xFF75777E),
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }
}
