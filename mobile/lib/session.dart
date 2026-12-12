import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:web_socket_channel/web_socket_channel.dart';
import 'models.dart';

enum Link { idle, connecting, live, reconnecting, failed }

/// One live connection to a PC: signalling (LAN first, internet relay as fall-back) + WebRTC video + input channel.
/// If the link drops (Wi-Fi → mobile data, PC sleeps…) it reconnects by itself and picks the best route again.
class Session extends ChangeNotifier {
  Session(this.pc);
  final Pc pc;
  final renderer = RTCVideoRenderer();
  Link link = Link.idle;
  String via = ''; // 'Wi-Fi' | 'Internet'
  String error = '';
  int rttMs = -1;
  bool control = true, injectorOk = true;
  List<Map<String, dynamic>> screens = [];
  int curScreen = 0;
  String hostName = '';

  WebSocketChannel? _ws;
  StreamSubscription? _wsSub;
  RTCPeerConnection? _peer;
  RTCDataChannel? _ctl, _mv;
  String _sid = '';
  Completer<void>? _connected;
  Timer? _ping, _watch;
  bool _closed = false, _running = false;
  int _lastMv = 0;
  final List<Map<String, dynamic>> _pendingIce = [];
  bool _remoteSet = false;

  Map<String, dynamic> get _ice {
    final servers = <Map<String, dynamic>>[
      {'urls': ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302']}
    ];
    final t = pc.turn.split(',').map((e) => e.trim()).toList();
    if (t.isNotEmpty && t[0].isNotEmpty) {
      servers.add({'urls': [t[0]], 'username': t.length > 1 ? t[1] : '', 'credential': t.length > 2 ? t[2] : ''});
    }
    return {'iceServers': servers, 'sdpSemantics': 'unified-plan'};
  }

  Future<void> start() async {
    await renderer.initialize();
    _loop();
  }

  Future<void> _loop() async {
    if (_running) return;
    _running = true;
    var tries = 0;
    while (!_closed) {
      link = tries == 0 ? Link.connecting : Link.reconnecting;
      notifyListeners();
      final routes = <String>[if (pc.lan.isNotEmpty) 'lan', if (pc.relay.isNotEmpty) 'relay'];
      var ok = false;
      for (final r in routes) {
        if (_closed) break;
        try {
          await _connect(r);
          ok = true;
          break;
        } catch (e) {
          error = '$e';
          await _teardown();
        }
      }
      if (ok) {
        tries = 0;
        link = Link.live;
        error = '';
        pc.last = DateTime.now();
        notifyListeners();
        // wait here until the connection dies, then loop again
        final dead = Completer<void>();
        _onDead = () {
          if (!dead.isCompleted) dead.complete();
        };
        await dead.future;
        await _teardown();
      } else {
        tries++;
        link = Link.failed;
        notifyListeners();
        await Future.delayed(Duration(seconds: tries < 3 ? 2 : 5));
      }
    }
    _running = false;
  }

  VoidCallback? _onDead;

  Future<void> _connect(String route) async {
    _sid = randomId(8);
    _remoteSet = false;
    _pendingIce.clear();
    _connected = Completer<void>();
    final ready = Completer<void>();

    // 1) signalling channel
    if (route == 'lan') {
      final ch = await _firstOpen(pc.lan.map((u) => Uri.parse(u)).toList());
      _ws = ch;
      via = 'Wi-Fi';
    } else {
      final u = Uri.parse('${pc.relay}/ws?room=${pc.room}&role=phone');
      final ch = WebSocketChannel.connect(u);
      await ch.ready.timeout(const Duration(seconds: 8));
      _ws = ch;
      via = 'Internet';
    }
    _wsSub = _ws!.stream.listen((raw) => _onSignal(raw, ready), onDone: () {
      if (link == Link.live) return; // media keeps flowing without signalling
      if (!_connected!.isCompleted) _connected!.completeError('Signalling closed');
    }, onError: (e) {
      if (!_connected!.isCompleted) _connected!.completeError('$e');
    });

    // 2) hello (the relay tells us when the PC is online)
    final did = await Store.phoneId();
    void hello() {
      final ts = DateTime.now().millisecondsSinceEpoch;
      _ws?.sink.add(jsonEncode({
        't': 'hello', 'sid': _sid, 'did': did, 'name': Platform.isIOS ? 'iPhone' : 'Android phone', 'plat': Platform.operatingSystem,
        'ts': ts, 'room': pc.room, 'mac': pc.hmac('hello\n$_sid\n$did\n$ts'),
      }));
    }

    _sayHello = hello;
    if (route == 'lan') {
      hello();
    } else {
      // wait for {peers: host:true} (handled in _onSignal) – but give up if the PC never shows up
      ready.future.timeout(const Duration(seconds: 8)).then((_) {}, onError: (_) {
        if (!_connected!.isCompleted) _connected!.completeError('PC is offline');
      });
    }

    // 3) wait for media
    await _connected!.future.timeout(const Duration(seconds: 15), onTimeout: () => throw 'Timed out connecting via $via');
    _startPing();
  }

  VoidCallback? _sayHello;

  Future<WebSocketChannel> _firstOpen(List<Uri> urls) {
    final c = Completer<WebSocketChannel>();
    var failed = 0;
    for (final u in urls) {
      try {
        final ch = WebSocketChannel.connect(u);
        ch.ready.timeout(const Duration(seconds: 2)).then((_) {
          if (!c.isCompleted) {
            c.complete(ch);
          } else {
            ch.sink.close();
          }
        }, onError: (_) {
          if (++failed == urls.length && !c.isCompleted) c.completeError('PC not reachable on Wi-Fi');
        });
      } catch (_) {
        if (++failed == urls.length && !c.isCompleted) c.completeError('PC not reachable on Wi-Fi');
      }
    }
    return c.future;
  }

  Future<void> _onSignal(dynamic raw, Completer<void> ready) async {
    Map<String, dynamic> m;
    try {
      m = jsonDecode(raw as String);
    } catch (_) {
      return;
    }
    final t = m['t'];
    if (t == 'peers') {
      if (m['host'] == true && !ready.isCompleted) {
        ready.complete();
        _sayHello?.call();
      }
      return;
    }
    if (t == 'peer-left') return;
    if (m['sid'] != _sid) return;
    if (t == 'bye') {
      _onDead?.call();
      return;
    }
    final data = (m['data'] ?? '') as String;
    if (pc.hmac('$t\n$_sid\n$data') != m['mac']) return; // forged / wrong PC
    if (t == 'offer') {
      await _makePeer();
      await _peer!.setRemoteDescription(RTCSessionDescription(data, 'offer'));
      _remoteSet = true;
      final ans = await _peer!.createAnswer();
      await _peer!.setLocalDescription(ans);
      _sendSigned('answer', ans.sdp ?? '');
      for (final c in _pendingIce) {
        await _peer!.addCandidate(RTCIceCandidate(c['candidate'], c['sdpMid'], c['sdpMLineIndex']));
      }
      _pendingIce.clear();
    } else if (t == 'ice') {
      final c = jsonDecode(data) as Map<String, dynamic>;
      if (c['candidate'] == null || (c['candidate'] as String).isEmpty) return;
      if (_peer != null && _remoteSet) {
        await _peer!.addCandidate(RTCIceCandidate(c['candidate'], c['sdpMid'], c['sdpMLineIndex']));
      } else {
        _pendingIce.add(c);
      }
    }
  }

  void _sendSigned(String t, String data) {
    _ws?.sink.add(jsonEncode({'t': t, 'sid': _sid, 'data': data, 'mac': pc.hmac('$t\n$_sid\n$data')}));
  }

  Future<void> _makePeer() async {
    final p = await createPeerConnection(_ice);
    _peer = p;
    p.onIceCandidate = (c) {
      if (c.candidate == null) return;
      _sendSigned('ice', jsonEncode({'candidate': c.candidate, 'sdpMid': c.sdpMid, 'sdpMLineIndex': c.sdpMLineIndex}));
    };
    p.onTrack = (e) {
      if (e.streams.isNotEmpty) {
        renderer.srcObject = e.streams.first;
        notifyListeners();
      }
    };
    p.onDataChannel = (ch) {
      if (ch.label == 'ctl') _ctl = ch;
      if (ch.label == 'mv') _mv = ch;
      ch.onMessage = (m) => _onData(m.text);
    };
    p.onConnectionState = (s) {
      if (s == RTCPeerConnectionState.RTCPeerConnectionStateConnected) {
        if (_connected != null && !_connected!.isCompleted) _connected!.complete();
        _watch?.cancel();
      } else if (s == RTCPeerConnectionState.RTCPeerConnectionStateFailed || s == RTCPeerConnectionState.RTCPeerConnectionStateClosed) {
        _fail();
      } else if (s == RTCPeerConnectionState.RTCPeerConnectionStateDisconnected) {
        _watch?.cancel();
        _watch = Timer(const Duration(seconds: 4), _fail); // ride out short Wi-Fi blips
      }
    };
  }

  void _fail() {
    if (_connected != null && !_connected!.isCompleted) {
      _connected!.completeError('Connection failed');
    } else {
      _onDead?.call();
    }
  }

  void _onData(String s) {
    Map<String, dynamic> m;
    try {
      m = jsonDecode(s);
    } catch (_) {
      return;
    }
    switch (m['t']) {
      case 'pong':
        rttMs = DateTime.now().millisecondsSinceEpoch - (m['ts'] as int);
        notifyListeners();
        break;
      case 'info':
        if (m['host'] != null) hostName = m['host'];
        if (m['screens'] != null) screens = List<Map<String, dynamic>>.from(m['screens']);
        if (m['cur'] != null) curScreen = m['cur'];
        if (m['control'] != null) control = m['control'];
        if (m['inj'] != null) injectorOk = m['inj'];
        notifyListeners();
        break;
    }
  }

  void _startPing() {
    _ping?.cancel();
    _ping = Timer.periodic(const Duration(seconds: 2), (_) => send({'t': 'ping', 'ts': DateTime.now().millisecondsSinceEpoch}));
  }

  /// Input events: moves go on the unreliable low-latency channel, everything else is reliable + ordered.
  void send(Map<String, dynamic> ev) {
    final ch = (ev['t'] == 'move' && _mv?.state == RTCDataChannelState.RTCDataChannelOpen) ? _mv : _ctl;
    if (ch == null || ch.state != RTCDataChannelState.RTCDataChannelOpen) return;
    ch.send(RTCDataChannelMessage(jsonEncode(ev)));
  }

  void move(double x, double y) {
    final now = DateTime.now().millisecondsSinceEpoch;
    if (now - _lastMv < 12) return;
    _lastMv = now;
    send({'t': 'move', 'x': x, 'y': y});
  }

  void quality(int kbps) => send({'t': 'quality', 'kbps': kbps});
  void selectScreen(int i) => send({'t': 'screen', 'i': i});

  Future<void> _teardown() async {
    _ping?.cancel();
    _watch?.cancel();
    try {
      _ctl?.close();
      _mv?.close();
      await _peer?.close();
    } catch (_) {}
    _ctl = _mv = null;
    _peer = null;
    try {
      _ws?.sink.add(jsonEncode({'t': 'bye', 'sid': _sid}));
    } catch (_) {}
    await _wsSub?.cancel();
    try {
      await _ws?.sink.close();
    } catch (_) {}
    _ws = null;
    rttMs = -1;
  }

  Future<void> close() async {
    _closed = true;
    _onDead?.call();
    await _teardown();
    await renderer.dispose();
  }
}
