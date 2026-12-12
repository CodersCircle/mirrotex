import 'dart:io';
import 'models.dart';

/// Wake-on-LAN: broadcast "magic packets" for the PC's network adapters. Works only from the same Wi-Fi/LAN
/// and only if the PC's adapter has Wake-on-LAN enabled (wired Ethernet is the reliable case).
Future<bool> wakePc(Pc pc) async {
  if (pc.macs.isEmpty) return false;
  final sock = await RawDatagramSocket.bind(InternetAddress.anyIPv4, 0);
  sock.broadcastEnabled = true;
  final targets = <InternetAddress>{InternetAddress('255.255.255.255')};
  for (final u in pc.lan) {
    try {
      final h = Uri.parse(u).host.split('.');
      if (h.length == 4) targets.add(InternetAddress('${h[0]}.${h[1]}.${h[2]}.255'));
    } catch (_) {}
  }
  for (final mac in pc.macs) {
    final b = mac.split(RegExp(r'[:-]')).map((x) => int.parse(x, radix: 16)).toList();
    if (b.length != 6) continue;
    final packet = [...List.filled(6, 0xff), for (var i = 0; i < 16; i++) ...b];
    for (final t in targets) {
      for (final port in [9, 7]) {
        sock.send(packet, t, port);
      }
    }
  }
  await Future.delayed(const Duration(milliseconds: 200));
  sock.close();
  return true;
}
