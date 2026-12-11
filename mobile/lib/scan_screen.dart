import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

class ScanScreen extends StatefulWidget {
  const ScanScreen({super.key});
  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  bool _done = false;
  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Scan pairing QR'), backgroundColor: Colors.transparent),
        body: Stack(children: [
          MobileScanner(onDetect: (cap) {
            if (_done) return;
            for (final b in cap.barcodes) {
              final v = b.rawValue;
              if (v != null && v.startsWith('mirrotex://pair')) {
                _done = true;
                Navigator.of(context).pop(v);
                return;
              }
            }
          }),
          const Align(
            alignment: Alignment.bottomCenter,
            child: Padding(padding: EdgeInsets.all(28), child: Text('On your PC: Mirrotex → More → Phone remote → Pair a new phone', textAlign: TextAlign.center, style: TextStyle(color: Colors.white70))),
          ),
        ]),
      );
}
