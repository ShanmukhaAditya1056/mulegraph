import 'package:flutter/material.dart';
import 'report_incident_step2_screen.dart';

class ReportIncidentStep1Screen extends StatefulWidget {
  const ReportIncidentStep1Screen({super.key});

  @override
  State<ReportIncidentStep1Screen> createState() => _ReportIncidentStep1ScreenState();
}

class _ReportIncidentStep1ScreenState extends State<ReportIncidentStep1Screen> {
  final TextEditingController _victimNameController = TextEditingController();
  final TextEditingController _amountController = TextEditingController();
  final TextEditingController _dateController = TextEditingController();
  String _selectedCategory = 'Financial Fraud';

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8F9FF),
      appBar: AppBar(
        backgroundColor: Colors.white.withOpacity(0.85),
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.close, color: Color(0xFF0B1C30)),
          onPressed: () => Navigator.pop(context),
        ),
        title: const Text('Report Incident', style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 18, fontWeight: FontWeight.bold, color: Color(0xFF0B1C30))),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1.0),
          child: Container(color: const Color(0xFFDCE9FF), height: 1.0),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Progress Indicator
            Row(
              children: [
                Expanded(child: Container(height: 4, decoration: BoxDecoration(color: const Color(0xFF0F1E36), borderRadius: BorderRadius.circular(2)))),
                const SizedBox(width: 4),
                Expanded(child: Container(height: 4, decoration: BoxDecoration(color: const Color(0xFFDCE9FF), borderRadius: BorderRadius.circular(2)))),
                const SizedBox(width: 4),
                Expanded(child: Container(height: 4, decoration: BoxDecoration(color: const Color(0xFFDCE9FF), borderRadius: BorderRadius.circular(2)))),
              ],
            ),
            const SizedBox(height: 24),
            
            const Text('Step 1: Incident Details', style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 24, fontWeight: FontWeight.bold, color: Color(0xFF0B1C30))),
            const SizedBox(height: 8),
            const Text('Please provide primary information about the reported fraudulent transaction.', style: TextStyle(fontFamily: 'Hanken Grotesk', fontSize: 14, color: Color(0xFF44474D))),
            const SizedBox(height: 24),

            _buildLabel('Victim / Complainant Name'),
            _buildTextField(_victimNameController, 'Enter full name'),
            
            const SizedBox(height: 16),
            _buildLabel('Transaction Amount (₹)'),
            _buildTextField(_amountController, 'e.g. 50000', keyboardType: TextInputType.number),
            
            const SizedBox(height: 16),
            _buildLabel('Date of Incident'),
            _buildTextField(_dateController, 'YYYY-MM-DD', suffixIcon: Icons.calendar_today),
            
            const SizedBox(height: 16),
            _buildLabel('Fraud Category'),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: const Color(0xFFEFF4FF),
                borderRadius: BorderRadius.circular(12),
              ),
              child: DropdownButtonHideUnderline(
                child: DropdownButton<String>(
                  value: _selectedCategory,
                  isExpanded: true,
                  icon: const Icon(Icons.keyboard_arrow_down, color: Color(0xFF44474D)),
                  items: ['Financial Fraud', 'Identity Theft', 'Phishing', 'Other'].map((String value) {
                    return DropdownMenuItem<String>(
                      value: value,
                      child: Text(value, style: const TextStyle(fontFamily: 'Hanken Grotesk', fontSize: 14, color: Color(0xFF0B1C30))),
                    );
                  }).toList(),
                  onChanged: (newValue) {
                    setState(() {
                      _selectedCategory = newValue!;
                    });
                  },
                ),
              ),
            ),
            
            const SizedBox(height: 48),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: () {
                  Navigator.push(context, MaterialPageRoute(builder: (context) => const ReportIncidentStep2Screen()));
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF0F1E36),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                child: const Text('Proceed to Step 2', style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 16, fontWeight: FontWeight.w600)),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildLabel(String text) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8.0),
      child: Text(text, style: const TextStyle(fontFamily: 'Space Grotesk', fontSize: 14, fontWeight: FontWeight.w600, color: Color(0xFF0B1C30))),
    );
  }

  Widget _buildTextField(TextEditingController controller, String hint, {TextInputType keyboardType = TextInputType.text, IconData? suffixIcon}) {
    return TextField(
      controller: controller,
      keyboardType: keyboardType,
      style: const TextStyle(fontFamily: 'Hanken Grotesk', fontSize: 14, color: Color(0xFF0B1C30)),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(color: Color(0xFF75777E)),
        filled: true,
        fillColor: const Color(0xFFEFF4FF),
        suffixIcon: suffixIcon != null ? Icon(suffixIcon, color: const Color(0xFF75777E)) : null,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
      ),
    );
  }
}
