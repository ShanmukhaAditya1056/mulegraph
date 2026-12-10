import 'package:flutter/material.dart';
import '../theme.dart';

class TransactionTimelineScreen extends StatelessWidget {
  const TransactionTimelineScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppTheme.background,
      appBar: AppBar(
        title: const Text('Transaction Timeline'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          _buildTimelineNode(
            context,
            time: '14:32:10',
            amount: '₹50,000',
            status: 'Layering',
            nodeRef: 'NODE-A7',
            isCritical: true,
          ),
          _buildTimelineLine(),
          _buildTimelineNode(
            context,
            time: '14:28:45',
            amount: '₹25,000',
            status: 'Split Transfer',
            nodeRef: 'NODE-B2',
            isCritical: true,
          ),
          _buildTimelineLine(),
          _buildTimelineNode(
            context,
            time: '14:25:00',
            amount: '₹25,000',
            status: 'Split Transfer',
            nodeRef: 'NODE-C9',
            isCritical: false,
          ),
          _buildTimelineLine(),
          _buildTimelineNode(
            context,
            time: '14:10:00',
            amount: '₹50,000',
            status: 'Initial Deposit',
            nodeRef: 'SRC-XYZ',
            isCritical: false,
          ),
        ],
      ),
    );
  }

  Widget _buildTimelineLine() {
    return Container(
      height: 40,
      width: 2,
      margin: const EdgeInsets.only(left: 39, bottom: 8, top: 8),
      color: AppTheme.border,
      alignment: Alignment.centerLeft,
    );
  }

  Widget _buildTimelineNode(BuildContext context, {
    required String time,
    required String amount,
    required String status,
    required String nodeRef,
    required bool isCritical,
  }) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 60,
          child: Text(
            time,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: AppTheme.textSecondary,
              fontFamily: 'JetBrains Mono',
            ),
          ),
        ),
        Container(
          margin: const EdgeInsets.only(top: 2, left: 8, right: 16),
          width: 12,
          height: 12,
          decoration: BoxDecoration(
            color: isCritical ? AppTheme.danger : AppTheme.primary,
            shape: BoxShape.circle,
            border: Border.all(color: Colors.white, width: 2),
            boxShadow: [
              BoxShadow(
                color: (isCritical ? AppTheme.danger : AppTheme.primary).withOpacity(0.3),
                blurRadius: 8,
              )
            ],
          ),
        ),
        Expanded(
          child: Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: AppTheme.surface,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: isCritical ? AppTheme.danger.withOpacity(0.3) : AppTheme.border,
              ),
              boxShadow: [
                BoxShadow(
                  color: AppTheme.primaryDark.withOpacity(0.04),
                  blurRadius: 8,
                  offset: const Offset(0, 4),
                )
              ],
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      amount,
                      style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                        fontFamily: 'JetBrains Mono',
                        fontSize: 16,
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(
                        color: isCritical ? AppTheme.danger.withOpacity(0.08) : AppTheme.primary.withOpacity(0.08),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        status.toUpperCase(),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: isCritical ? AppTheme.danger : AppTheme.primary,
                          fontSize: 10,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  'Hop Reference: $nodeRef',
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: AppTheme.textSecondary,
                    fontSize: 12,
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
