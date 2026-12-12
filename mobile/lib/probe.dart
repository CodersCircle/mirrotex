import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'models.dart';

enum Presence { unknown, lan, internet, offline }

/// Is this PC reachable right now? LAN first (direct TCP to the PC's signalling port), then the internet relay.
Future<Presence> probe(Pc pc) async {
  final lan = Future.wait(pc.lan.map((u) async {
    try {
      final uri = Uri.parse(u);
      final s = await Socket.connect(uri.host, uri.port, timeout: const Duration(milliseconds: 1500));
      s.destroy();
      return true;
    } catch (_) {
      return false;
    }
  })).then((r) => r.any((x) => x));
  Future<bool> internet() async {
    if (!pc.relay.startsWith('http')) return false;
    final c = HttpClient()..connectionTimeout = const Duration(seconds: 5);
    try {
      final req = await c.getUrl(Uri.parse('${pc.relay.replaceAll(RegExp(r'/+$'), '')}/?room=${pc.room}&role=phone&act=status'));
      final res = await req.close().timeout(const Duration(seconds: 6));
      final j = jsonDecode(await res.transform(utf8.decoder).join()) as Map<String, dynamic>;
      return j['host'] == true;
    } catch (_) {
      return false;
    } finally {
      c.close(force: true);
    }
  }

  if (await lan) return Presence.lan;
  return await internet() ? Presence.internet : Presence.offline;
}
