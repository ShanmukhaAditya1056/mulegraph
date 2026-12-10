import 'package:flutter/material.dart';
import '../services/api_service.dart';

class NetworkOverviewScreen extends StatefulWidget {
  final String accountId;
  const NetworkOverviewScreen({super.key, this.accountId = 'acc_01'});

  @override
  State<NetworkOverviewScreen> createState() => _NetworkOverviewScreenState();
}

class _NetworkOverviewScreenState extends State<NetworkOverviewScreen> {
  final ApiService _apiService = ApiService();
  bool _isLoading = true;
  String? _error;
  int _nodeCount = 0;
  int _edgeCount = 0;

  @override
  void initState() {
    super.initState();
    _loadNetwork();
  }

  Future<void> _loadNetwork() async {
    try {
      final data = await _apiService.fetchNetwork(widget.accountId);
      
      final edges = data['edges'] as List<dynamic>? ?? [];
      
      // Calculate unique nodes
      final Set<String> uniqueNodes = {};
      for (var edge in edges) {
        if (edge['source'] != null && edge['source']['id'] != null) {
          uniqueNodes.add(edge['source']['id'].toString());
        }
        if (edge['target'] != null && edge['target']['id'] != null) {
          uniqueNodes.add(edge['target']['id'].toString());
        }
      }

      setState(() {
        _edgeCount = edges.length;
        _nodeCount = uniqueNodes.length;
        _isLoading = false;
      });
    } catch (e) {
      setState(() {
        _error = e.toString();
        _isLoading = false;
      });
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
          'Network Overview',
          style: TextStyle(
            fontFamily: 'Space Grotesk',
            fontSize: 18,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0B1C30),
          ),
        ),
      ),
      body: _isLoading 
        ? const Center(child: CircularProgressIndicator())
        : _error != null
          ? Center(child: Text('Failed to load network: $_error'))
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Status Card
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFFBA1A1A).withOpacity(0.3)),
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 48,
                          height: 48,
                          decoration: BoxDecoration(
                            color: const Color(0xFFFFDAD6),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: const Icon(Icons.hub, color: Color(0xFFBA1A1A)),
                        ),
                        const SizedBox(width: 16),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Cluster #${widget.accountId}',
                                style: const TextStyle(
                                  fontFamily: 'Space Grotesk',
                                  fontSize: 18,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF0B1C30),
                                ),
                              ),
                              const SizedBox(height: 4),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFBA1A1A),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: const Text(
                                  '91% NETWORK RISK',
                                  style: TextStyle(
                                    fontFamily: 'JetBrains Mono',
                                    fontSize: 9,
                                    fontWeight: FontWeight.w700,
                                    color: Colors.white,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 24),

                  // Metrics
                  Row(
                    children: [
                      Expanded(child: _buildMetricCard('Nodes', '$_nodeCount')),
                      const SizedBox(width: 12),
                      Expanded(child: _buildMetricCard('Edges', '$_edgeCount')),
                      const SizedBox(width: 12),
                      Expanded(child: _buildMetricCard('Avg Hops', '3.2')),
                    ],
                  ),
                  const SizedBox(height: 24),

                  // AI summary
                  const Text(
                    'GRAPH AI SUMMARY',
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
                      color: const Color(0xFFDCE9FF).withOpacity(0.3),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFFD3E4FE)),
                    ),
                    child: const Text(
                      'This subgraph exhibits strong homophily with previously flagged mule rings. A high concentration of newly activated dormant accounts acts as a sink for funds originating from suspicious payment gateways.',
                      style: TextStyle(
                        fontFamily: 'Hanken Grotesk',
                        fontSize: 14,
                        color: Color(0xFF44474D),
                        height: 1.5,
                      ),
                    ),
                  ),
                  const SizedBox(height: 32),

                  // Actions
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: () {
                        // Navigate to Interactive Graph
                      },
                      icon: const Icon(Icons.schema),
                      label: const Text(
                        'Launch Interactive Graph Canvas',
                        style: TextStyle(
                          fontFamily: 'Space Grotesk',
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF0F1E36), 
                        foregroundColor: Colors.white, 
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), 
                        padding: const EdgeInsets.symmetric(vertical: 16)
                      ),
                    ),
                  ),
                ],
              ),
            ),
    );
  }

  Widget _buildMetricCard(String title, String value) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFDCE9FF)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title.toUpperCase(),
            style: const TextStyle(
              fontFamily: 'JetBrains Mono',
              fontSize: 10,
              fontWeight: FontWeight.w700,
              color: Color(0xFF75777E),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            value,
            style: const TextStyle(
              fontFamily: 'Space Grotesk',
              fontSize: 24,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0B1C30),
            ),
          ),
        ],
      ),
    );
  }
}
