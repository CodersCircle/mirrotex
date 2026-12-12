import 'dart:convert';
import 'dart:math';
import 'package:crypto/crypto.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// A paired PC. The secret comes from the pairing QR and signs every signalling message.
class Pc {
  Pc({required this.id, required this.name, required this.secret, required this.lan, required this.relay, this.turn = '', this.last, this.macs = const []});
  final String id; // host id
  String name;
  final String secret;
  List<String> lan; // ws://ip:port — tried first
  String turn; // turn:host:3478,user,pass (optional)
  String relay; // wss://relay — fallback
  DateTime? last;
  List<String> macs; // PC network adapters (for Wake-on-LAN)

  String get room => sha256.convert(utf8.encode('mirrotex-room:$secret')).toString().substring(0, 32);
  String hmac(String s) => base64Url.encode(Hmac(sha256, utf8.encode(secret)).convert(utf8.encode(s)).bytes).replaceAll('=', '');

  Map<String, dynamic> toJson() => {'id': id, 'name': name, 'secret': secret, 'lan': lan, 'relay': relay, 'turn': turn, 'macs': macs, 'last': last?.toIso8601String()};
  factory Pc.fromJson(Map<String, dynamic> j) => Pc(
        id: j['id'], name: j['name'] ?? 'PC', secret: j['secret'], lan: List<String>.from(j['lan'] ?? const []), relay: fixRelay(j['relay'] ?? ''), turn: j['turn'] ?? '', macs: List<String>.from(j['macs'] ?? const []),
        last: j['last'] == null ? null : DateTime.tryParse(j['last']));

  /// mirrotex://pair?d=BASE64URL_JSON — shown as a QR (or copied link) by the desktop app.
  static Pc? parse(String code) {
    try {
      final u = Uri.parse(code.trim());
      if (u.scheme != 'mirrotex' || u.host != 'pair') return null;
      var d = u.queryParameters['d'] ?? '';
      while (d.length % 4 != 0) {
        d += '=';
      }
      final j = jsonDecode(utf8.decode(base64Url.decode(d))) as Map<String, dynamic>;
      return Pc(id: j['h'], name: j['n'] ?? 'PC', secret: j['s'], lan: List<String>.from(j['l'] ?? const []), relay: fixRelay(j['r'] ?? ''), turn: j['t'] ?? '', macs: List<String>.from(j['m'] ?? const []));
    } catch (_) {
      return null;
    }
  }
}

class Store {
  static Future<List<Pc>> load() async {
    final p = await SharedPreferences.getInstance();
    try {
      return (jsonDecode(p.getString('pcs') ?? '[]') as List).map((e) => Pc.fromJson(e)).toList();
    } catch (_) {
      return [];
    }
  }

  /// Persist changes made to one PC (e.g. its MAC addresses learnt while connected).
  static Future<void> update(Pc pc) async {
    final l = await load();
    final i = l.indexWhere((e) => e.id == pc.id);
    if (i >= 0) {
      l[i] = pc;
      await save(l);
    }
  }

  static Future<void> save(List<Pc> pcs) async => (await SharedPreferences.getInstance()).setString('pcs', jsonEncode(pcs.map((e) => e.toJson()).toList()));

  static Future<String> phoneId() async {
    final p = await SharedPreferences.getInstance();
    var id = p.getString('phoneId');
    if (id == null) {
      final r = Random.secure();
      id = base64Url.encode(List.generate(9, (_) => r.nextInt(256))).replaceAll('=', '');
      await p.setString('phoneId', id);
    }
    return id;
  }
}

String randomId([int n = 9]) {
  final r = Random.secure();
  return base64Url.encode(List.generate(n, (_) => r.nextInt(256))).replaceAll('=', '');
}

const kRelay = 'https://mirrotex.coderscircle.in/relay';

/// Older pairings stored a WebSocket relay that no longer exists; use the hosted HTTP relay instead.
String fixRelay(String r) => (r.isEmpty || r.contains('relay.mirrotex.coderscircle.in')) ? kRelay : r;
