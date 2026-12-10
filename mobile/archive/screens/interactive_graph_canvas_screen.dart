import 'package:flutter/material.dart';

class InteractiveGraphCanvasScreen extends StatefulWidget {
  const InteractiveGraphCanvasScreen({super.key});

  @override
  State<InteractiveGraphCanvasScreen> createState() => _InteractiveGraphCanvasScreenState();
}

class _InteractiveGraphCanvasScreenState extends State<InteractiveGraphCanvasScreen> {
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0B1C30), // Dark mode canvas
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F1E36),
        iconTheme: const IconThemeData(color: Colors.white),
        title: const Text('Node 1xb8decb', style: TextStyle(fontFamily: 'Space Grotesk', fontSize: 18, fontWeight: FontWeight.bold, color: Colors.white)),
        actions: [
          IconButton(icon: const Icon(Icons.share, color: Colors.white), onPressed: () {}),
        ],
      ),
      body: Stack(
        children: [
          // Simulated graph nodes
          Positioned(
            top: 100, left: 100,
            child: _buildNode('Source Node', Icons.account_circle, const Color(0xFFBA1A1A)),
          ),
          Positioned(
            top: 250, left: 200,
            child: _buildNode('Mule A', Icons.person, const Color(0xFFE5EEFF), textColor: const Color(0xFF0B1C30)),
          ),
          Positioned(
            top: 150, left: 300,
            child: _buildNode('Mule B', Icons.person, const Color(0xFFE5EEFF), textColor: const Color(0xFF0B1C30)),
          ),
          
          // Tool tray at bottom
          Positioned(
            bottom: 32,
            left: 16,
            right: 16,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              decoration: BoxDecoration(
                color: Colors.white.withOpacity(0.1),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: Colors.white.withOpacity(0.2)),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceAround,
                children: [
                  _buildTool(Icons.search, 'Find'),
                  _buildTool(Icons.filter_alt, 'Filter'),
                  _buildTool(Icons.layers, 'Layers'),
                  _buildTool(Icons.play_arrow, 'Animate'),
                ],
              ),
            ),
          )
        ],
      ),
    );
  }

  Widget _buildNode(String label, IconData icon, Color bg, {Color textColor = Colors.white}) {
    return Column(
      children: [
        Container(
          width: 48, height: 48,
          decoration: BoxDecoration(color: bg, shape: BoxShape.circle, boxShadow: [BoxShadow(color: bg.withOpacity(0.5), blurRadius: 12)]),
          child: Icon(icon, color: textColor, size: 24),
        ),
        const SizedBox(height: 4),
        Text(label, style: const TextStyle(fontFamily: 'JetBrains Mono', fontSize: 10, color: Colors.white, fontWeight: FontWeight.bold)),
      ],
    );
  }

  Widget _buildTool(IconData icon, String label) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, color: Colors.white, size: 20),
        const SizedBox(height: 4),
        Text(label, style: const TextStyle(fontFamily: 'Hanken Grotesk', fontSize: 10, color: Colors.white)),
      ],
    );
  }
}
