import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/mg_ui.dart';

/// Demo traffic, as on the web app's Dataset page: start or stop a stream of synthetic payments, or send one
/// mule ring through the same intake a bank would use. The scoring worker then raises the alerts.
class SimulatorScreen extends StatefulWidget {
  const SimulatorScreen({super.key});

  @override
  State<SimulatorScreen> createState() => _SimulatorScreenState();
}

class _SimulatorScreenState extends State<SimulatorScreen> {
  final _api = ApiService();
  bool _streaming = false;
  bool _busy = false;

  Future<void> _run(Future<void> Function() action, String done, {bool? streaming}) async {
    setState(() => _busy = true);
    try {
      await action();
      if (!mounted) return;
      setState(() => _streaming = streaming ?? _streaming);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(done)));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(apiErrorText(e))));
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) => MgPage(
        title: 'Simulator',
        titleId: 'simulator_title',
        backId: 'simulator_back',
        subtitle: 'Synthetic payments for demos. They are saved with your other payments.',
        body: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const MgSectionTitle('Live stream', 'One random payment every 3 seconds between seven demo accounts'),
            MgButton(
              label: _streaming ? 'Streaming' : 'Start fraud simulation',
              semanticsId: 'simulator_start',
              icon: Icons.play_arrow,
              loading: _busy,
              onPressed: _streaming ? null : () => _run(_api.startSimulation, 'Live simulation started.', streaming: true),
            ),
            const SizedBox(height: 10),
            MgButton(
              label: 'Stop stream',
              semanticsId: 'simulator_stop',
              icon: Icons.stop,
              secondary: true,
              onPressed: _streaming && !_busy ? () => _run(_api.stopSimulation, 'Live simulation stopped.', streaming: false) : null,
            ),
            const SizedBox(height: 28),
            const MgSectionTitle('Mule ring demo', 'Ten payers, a hub and a cash-out account. The hub should become an alert.'),
            MgButton(
              label: 'Inject a mule ring',
              semanticsId: 'simulator_ring',
              icon: Icons.hub_outlined,
              secondary: true,
              onPressed: _busy ? null : () => _run(() => _api.startSimulation(ring: true), 'A mule ring is being scored. Watch Alerts.'),
            ),
          ],
        ),
      );
}
