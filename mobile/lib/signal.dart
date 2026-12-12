import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:web_socket_channel/web_socket_channel.dart';

/// Signalling transport used by [Session]: a WebSocket (LAN / ws relay) or HTTP long-poll (plain PHP hosting).
abstract class Sig {
  Stream<dynamic> get stream;
  Future<void> get ready;
  void add(String s);
  Future<void> close();
}

class WsSig implements Sig {
  WsSig(Uri u) : _ch = WebSocketChannel.connect(u);
  final WebSocketChannel _ch;
  @override
  Stream<dynamic> get stream => _ch.stream;
  @override
  Future<void> get ready => _ch.ready;
  @override
  void add(String s) => _ch.sink.add(s);
  @override
  Future<void> close() async {
    try {
      await _ch.sink.close();
    } catch (_) {}
  }
}

/// Talks to docs/relay/index.php: POST to send, long-poll GET to receive.
class PollSig implements Sig {
  PollSig(String base, String room) : _q = '${base.replaceAll(RegExp(r'/+$'), '')}/?room=$room&role=phone' {
    _loop();
  }
  final String _q;
  final _out = StreamController<dynamic>();
  final _ready = Completer<void>();
  final _http = HttpClient()..connectionTimeout = const Duration(seconds: 8);
  int _after = 0, _fails = 0;
  bool? _peer;
  bool _closed = false;

  @override
  Stream<dynamic> get stream => _out.stream;
  @override
  Future<void> get ready => _ready.future;

  Future<Map<String, dynamic>> _get(String url) async {
    final req = await _http.getUrl(Uri.parse(url));
    final res = await req.close().timeout(const Duration(seconds: 40));
    if (res.statusCode != 200) {
      await res.drain();
      throw 'HTTP ${res.statusCode}';
    }
    return jsonDecode(await res.transform(utf8.decoder).join()) as Map<String, dynamic>;
  }

  Future<void> _loop() async {
    var opened = false;
    while (!_closed) {
      try {
        final j = await _get('$_q&act=poll&after=$_after&wait=${opened ? 20 : 0}');
        _fails = 0;
        if (!opened) {
          opened = true;
          if (!_ready.isCompleted) _ready.complete();
        }
        final peer = j['peer'] == true;
        if (_peer != peer) {
          if (_peer == true && !peer) _out.add(jsonEncode({'t': 'peer-left'}));
          _peer = peer;
          _out.add(jsonEncode({'t': 'peers', 'host': peer, 'phone': true}));
        }
        for (final m in (j['msgs'] as List? ?? const [])) {
          final id = m['id'] as int;
          if (id > _after) _after = id;
          _out.add(m['m']);
        }
      } catch (e) {
        if (_closed) return;
        if (++_fails >= 3 || !opened) {
          if (!_ready.isCompleted) _ready.completeError('Internet relay unreachable');
          if (!_out.isClosed) _out.addError('Internet relay unreachable');
          await close();
          return;
        }
        await Future.delayed(const Duration(milliseconds: 1500));
      }
    }
  }

  @override
  void add(String s) {
    () async {
      try {
        final req = await _http.postUrl(Uri.parse('$_q&act=send'));
        req.headers.contentType = ContentType.text;
        req.write(s);
        final res = await req.close();
        await res.drain();
      } catch (_) {}
    }();
  }

  @override
  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    _http.close(force: true);
    if (!_out.isClosed) await _out.close();
  }
}
