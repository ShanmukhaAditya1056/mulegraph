import 'package:flutter/material.dart';
import 'cases_screen.dart';
import '../services/api_service.dart';

class ReportIncidentStep3Screen extends StatefulWidget {
  const ReportIncidentStep3Screen({super.key});

  @override
  State<ReportIncidentStep3Screen> createState() => _ReportIncidentStep3ScreenState();
}

class _ReportIncidentStep3ScreenState extends State<ReportIncidentStep3Screen> {
  bool _sec65bCertified = true;
  String _evidenceCategory = 'Bank Statement / UPI UTR Screenshot';
  bool _isSubmitting = false;
  bool _isSubmitted = false;

  final List<String> _categories = [
    'Bank Statement / UPI UTR Screenshot',
    'Perpetrator Chat & Call Transcript',
    'Remote Access Trojan (RAT) APK Sample',
    'Phishing Portal URL Screenshot',
  ];

  final List<Map<String, dynamic>> _files = [
    {
      'name': 'chat_export_whatsapp_perpetrator.pdf',
      'type': 'PDF',
      'size': '2.4 MB',
      'hash': 'SHA-256: 3a9f...e021 • 10:14 PM',
      'status': 'Verified Document',
      'badge': 'Hash Sealed',
      'icon': Icons.picture_as_pdf,
      'color': Color(0xFFBA1A1A),
    },
    {
      'name': 'upi_receipt_icici_450000.png',
      'type': 'PNG',
      'size': '1.1 MB',
      'hash': 'VPA: payquick.99x@icici',
      'status': 'OCR Matched (UTR 481920)',
      'badge': '',
      'icon': Icons.image,
      'color': Color(0xFF006C4A),
    },
  ];

  void _submitReport() async {
    setState(() => _isSubmitting = true);
    try {
      await ApiService().createIncident({
        'user_id': 'VPA_Mobile_User',
        'incident_type': _evidenceCategory,
        'description': 'Mobile App Submission with 2 uploaded files.',
        'reported_amount': 50000.0,
      });
      
      if (!mounted) return;
      setState(() {
        _isSubmitting = false;
        _isSubmitted = true;
      });

      await Future.delayed(const Duration(milliseconds: 1400));
      if (!mounted) return;
      showDialog(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          title: const Row(
            children: [
              Icon(Icons.verified, color: Color(0xFF006C4A)),
              SizedBox(width: 8),
              Text('Report Dispatched', style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 18, fontWeight: FontWeight.bold)),
            ],
          ),
          content: const Text(
            'Forensic Dossier #FR-2024-9912 has been successfully registered and dispatched to the backend API.',
            style: TextStyle(fontFamily: 'Hanken Grotesk', fontSize: 13),
          ),
          actions: [
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF0F1E36),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
              onPressed: () {
                Navigator.pop(ctx);
                Navigator.pushAndRemoveUntil(
                  context,
                  MaterialPageRoute(builder: (c) => const CasesScreen()),
                  (route) => route.isFirst,
                );
              },
              child: const Text('View in Investigation Reports'),
            ),
          ],
        ),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() { _isSubmitting = false; });
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Error: $e')));
    }
  }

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
          'Incident Reporting',
          style: TextStyle(
            fontFamily: 'Space Grotesk',
            fontSize: 18,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0B1C30),
          ),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.more_vert, color: Color(0xFF44474D)),
            onPressed: () {},
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Progress Stepper
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
              decoration: BoxDecoration(
                color: const Color(0xFFEFF4FF),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Stack(
                children: [
                  Positioned(
                    top: 14,
                    left: 30,
                    right: 30,
                    child: Container(
                      height: 2,
                      color: const Color(0xFF006C4A),
                    ),
                  ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      // Step 1: Done
                      Column(
                        children: [
                          Container(
                            width: 28,
                            height: 28,
                            decoration: const BoxDecoration(
                              color: Color(0xFF006C4A),
                              shape: BoxShape.circle,
                            ),
                            child: const Icon(Icons.check, size: 16, color: Colors.white),
                          ),
                          const SizedBox(height: 4),
                          const Text('Details', style: TextStyle(fontFamily: 'Hanken Grotesk', fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFF006C4A))),
                        ],
                      ),
                      // Step 2: Done
                      Column(
                        children: [
                          Container(
                            width: 28,
                            height: 28,
                            decoration: const BoxDecoration(
                              color: Color(0xFF006C4A),
                              shape: BoxShape.circle,
                            ),
                            child: const Icon(Icons.check, size: 16, color: Colors.white),
                          ),
                          const SizedBox(height: 4),
                          const Text('Transaction', style: TextStyle(fontFamily: 'Hanken Grotesk', fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFF006C4A))),
                        ],
                      ),
                      // Step 3: Active
                      Column(
                        children: [
                          Container(
                            width: 30,
                            height: 30,
                            decoration: BoxDecoration(
                              color: const Color(0xFF0F1E36),
                              shape: BoxShape.circle,
                              border: Border.all(color: const Color(0xFFD7E3FF), width: 3),
                            ),
                            alignment: Alignment.center,
                            child: const Text('3', style: TextStyle(fontFamily: 'JetBrains Mono', color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12)),
                          ),
                          const SizedBox(height: 4),
                          const Text('Evidence', style: TextStyle(fontFamily: 'Hanken Grotesk', fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFF0F1E36))),
                        ],
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Headline Group
            Row(
              children: const [
                Icon(Icons.verified_user, size: 14, color: Color(0xFF006C4A)),
                SizedBox(width: 6),
                Text(
                  'SEC 65B TELEMETRY CHAIN',
                  style: TextStyle(
                    fontFamily: 'JetBrains Mono',
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: Color(0xFF006C4A),
                    letterSpacing: 0.8,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            const Text(
              'Upload Forensic Evidence',
              style: TextStyle(
                fontFamily: 'Space Grotesk',
                fontSize: 22,
                fontWeight: FontWeight.w700,
                color: Color(0xFF0B1C30),
              ),
            ),
            const SizedBox(height: 4),
            const Text(
              'Attach cryptographically verified artefacts, chat logs & gateway settlement receipts.',
              style: TextStyle(
                fontFamily: 'Hanken Grotesk',
                fontSize: 12,
                color: Color(0xFF75777E),
              ),
            ),
            const SizedBox(height: 16),

            // Drag & Drop Upload Zone
            GestureDetector(
              onTap: () {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('File picker initiated...')),
                );
              },
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 20),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12),
                  boxShadow: [
                    BoxShadow(
                      color: const Color(0xFF0B1C30).withOpacity(0.02),
                      blurRadius: 8,
                      offset: const Offset(0, 2),
                    ),
                  ],
                ),
                child: Column(
                  children: [
                    Container(
                      width: 56,
                      height: 56,
                      decoration: const BoxDecoration(
                        color: Color(0xFFEFF4FF),
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(Icons.cloud_upload_outlined, size: 30, color: Color(0xFF0F1E36)),
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'Tap to upload screenshots or forensic documents',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontFamily: 'Space Grotesk',
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFF0B1C30),
                      ),
                    ),
                    const SizedBox(height: 4),
                    const Text(
                      'CSV, PDF, PNG, HEIC • MAX 25MB',
                      style: TextStyle(
                        fontFamily: 'JetBrains Mono',
                        fontSize: 9,
                        color: Color(0xFF75777E),
                        letterSpacing: 0.8,
                      ),
                    ),
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEFF4FF),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.lock, size: 12, color: Color(0xFF006C4A)),
                          SizedBox(width: 4),
                          Text(
                            'AES-256 Client-Side Enclave',
                            style: TextStyle(
                              fontFamily: 'JetBrains Mono',
                              fontSize: 9,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFF394761),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 20),

            // Attached Dossier Header
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  children: [
                    const Text(
                      'Attached Dossier',
                      style: TextStyle(
                        fontFamily: 'Space Grotesk',
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFF0B1C30),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFFD7E3FF),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        '${_files.length} Files',
                        style: const TextStyle(
                          fontFamily: 'JetBrains Mono',
                          fontSize: 9,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF0C1B33),
                        ),
                      ),
                    ),
                  ],
                ),
                const Row(
                  children: [
                    Icon(Icons.history, size: 14, color: Color(0xFF006C4A)),
                    SizedBox(width: 2),
                    Text(
                      'Audit Log',
                      style: TextStyle(
                        fontFamily: 'Hanken Grotesk',
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF006C4A),
                      ),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 10),

            // Files List
            ..._files.map((file) {
              return Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12),
                  boxShadow: [
                    BoxShadow(
                      color: const Color(0xFF0B1C30).withOpacity(0.02),
                      blurRadius: 6,
                      offset: const Offset(0, 2),
                    ),
                  ],
                ),
                child: Row(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: const Color(0xFFDCE9FF),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Stack(
                        alignment: Alignment.center,
                        children: [
                          Icon(file['icon'] as IconData, size: 22, color: file['color'] as Color),
                          Positioned(
                            bottom: 2,
                            right: 2,
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 1),
                              decoration: BoxDecoration(
                                color: file['color'] as Color,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                file['type'],
                                style: const TextStyle(fontFamily: 'JetBrains Mono', fontSize: 7, color: Colors.white, fontWeight: FontWeight.bold),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  file['name'],
                                  style: const TextStyle(
                                    fontFamily: 'Hanken Grotesk',
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF0B1C30),
                                  ),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              IconButton(
                                icon: const Icon(Icons.close, size: 16, color: Color(0xFF75777E)),
                                padding: EdgeInsets.zero,
                                constraints: const BoxConstraints(),
                                onPressed: () {
                                  setState(() => _files.remove(file));
                                },
                              ),
                            ],
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '${file['size']} • ${file['hash']}',
                            style: const TextStyle(
                              fontFamily: 'JetBrains Mono',
                              fontSize: 9,
                              color: Color(0xFF75777E),
                            ),
                          ),
                          const SizedBox(height: 6),
                          Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                decoration: BoxDecoration(
                                  color: const Color(0xFF82F5C1).withOpacity(0.4),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    const Icon(Icons.check_circle, size: 10, color: Color(0xFF00714E)),
                                    const SizedBox(width: 3),
                                    Text(
                                      file['status'],
                                      style: const TextStyle(
                                        fontFamily: 'JetBrains Mono',
                                        fontSize: 9,
                                        fontWeight: FontWeight.w700,
                                        color: Color(0xFF00714E),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              if ((file['badge'] as String).isNotEmpty) ...[
                                const SizedBox(width: 6),
                                Text(
                                  file['badge'],
                                  style: const TextStyle(
                                    fontFamily: 'JetBrains Mono',
                                    fontSize: 9,
                                    color: Color(0xFF75777E),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              );
            }),
            const SizedBox(height: 14),

            // Evidence Category Picker
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(12),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFF0B1C30).withOpacity(0.02),
                    blurRadius: 8,
                    offset: const Offset(0, 2),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'PRIMARY EVIDENCE CATEGORY',
                    style: TextStyle(
                      fontFamily: 'JetBrains Mono',
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF75777E),
                      letterSpacing: 0.8,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                    decoration: BoxDecoration(
                      color: const Color(0xFFEFF4FF),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: DropdownButtonHideUnderline(
                      child: DropdownButton<String>(
                        value: _evidenceCategory,
                        isExpanded: true,
                        icon: const Icon(Icons.expand_more, color: Color(0xFF75777E)),
                        items: _categories.map((c) {
                          return DropdownMenuItem(
                            value: c,
                            child: Text(
                              c,
                              style: const TextStyle(
                                fontFamily: 'Hanken Grotesk',
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFF0B1C30),
                              ),
                            ),
                          );
                        }).toList(),
                        onChanged: (val) {
                          if (val != null) setState(() => _evidenceCategory = val);
                        },
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Legal Compliance & Enclave
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFFEFF4FF),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Checkbox(
                        value: _sec65bCertified,
                        activeColor: const Color(0xFF0F1E36),
                        onChanged: (v) => setState(() => _sec65bCertified = v ?? true),
                      ),
                      const Expanded(
                        child: Text.rich(
                          TextSpan(
                            children: [
                              TextSpan(text: 'I certify these logs comply with '),
                              TextSpan(
                                text: 'Indian Evidence Act Sec 65B ',
                                style: TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF0F1E36)),
                              ),
                              TextSpan(text: 'digital continuity criteria.'),
                            ],
                          ),
                          style: TextStyle(fontFamily: 'Hanken Grotesk', fontSize: 12, color: Color(0xFF0B1C30)),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: const [
                        Row(
                          children: [
                            Icon(Icons.vpn_key, size: 14, color: Color(0xFF006C4A)),
                            SizedBox(width: 6),
                            Text(
                              'CERT-IND-8842 [Key: 7f8a...33d1]',
                              style: TextStyle(fontFamily: 'JetBrains Mono', fontSize: 10, color: Color(0xFF0B1C30)),
                            ),
                          ],
                        ),
                        Text(
                          'ACTIVE',
                          style: TextStyle(
                            fontFamily: 'JetBrains Mono',
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: Color(0xFF006C4A),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),

            // Submit Button
            SizedBox(
              width: double.infinity,
              height: 52,
              child: ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF0F1E36),
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  elevation: 0,
                ),
                onPressed: _isSubmitting || _isSubmitted ? null : _submitReport,
                child: _isSubmitting
                    ? const Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                          ),
                          SizedBox(width: 10),
                          Text(
                            'Anchoring to Incident Ledger...',
                            style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 14, fontWeight: FontWeight.bold),
                          ),
                        ],
                      )
                    : _isSubmitted
                        ? const Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(Icons.check_circle, color: Color(0xFF82F5C1), size: 20),
                              SizedBox(width: 8),
                              Text(
                                'Report #FR-2024-9912 Dispatched!',
                                style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 14, fontWeight: FontWeight.bold),
                              ),
                            ],
                          )
                        : const Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(Icons.lock_clock, color: Color(0xFF85F8C4), size: 20),
                              SizedBox(width: 8),
                              Text(
                                'Submit Forensic Report & Notify NPCI',
                                style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 14, fontWeight: FontWeight.bold),
                              ),
                            ],
                          ),
              ),
            ),
            const SizedBox(height: 10),
            const Center(
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.shield, size: 14, color: Color(0xFF006C4A)),
                  SizedBox(width: 4),
                  Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(text: 'Generates immutable cryptographic report token '),
                        TextSpan(text: '#FR-2024-9912', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF0B1C30))),
                      ],
                    ),
                    style: TextStyle(fontFamily: 'JetBrains Mono', fontSize: 10, color: Color(0xFF75777E)),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }
}
