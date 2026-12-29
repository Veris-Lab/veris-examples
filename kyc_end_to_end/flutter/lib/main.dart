import 'package:flutter/material.dart';

import 'kyc.dart';

void main() => runApp(const MaterialApp(home: KycPage()));

class KycPage extends StatefulWidget {
  const KycPage({super.key});

  @override
  State<KycPage> createState() => _KycPageState();
}

class _KycPageState extends State<KycPage> {
  bool _busy = false;
  String _message = 'You need your ID and a well-lit place.';

  Future<void> _verify() async {
    setState(() => _busy = true);
    String message;
    try {
      message = switch (await runKyc()) {
        'approved' => 'You are verified.',
        'review' => 'Thank you. We will look at this and get back to you.',
        _ => 'We could not verify you. Please try again.',
      };
    } on KycStopped catch (e) {
      message = e.message.isEmpty ? 'You need your ID and a well-lit place.' : e.message;
    } catch (_) {
      message = 'Something went wrong. Check your connection and try again.';
    }
    if (mounted) setState(() { _busy = false; _message = message; });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(_message, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 24),
                FilledButton(onPressed: _busy ? null : _verify, child: Text(_busy ? 'Please wait' : 'Verify me')),
              ],
            ),
          ),
        ),
      );
}
