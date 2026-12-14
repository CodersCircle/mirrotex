import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import 'models.dart';
import 'signal.dart';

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
  bool control = true, injectorOk = true, awake = false;
  List<Map<String, dynamic>> screens = [];
  int curScreen = 0;
  String hostName = '';
  // an app being pushed from the PC (Mirrotex → "Install an app on your phone")
  String? xferName;
  double xferPct = 0;
  String xferMsg = '';
  RandomAccessFile? _fout;
  String _fpath = '', _fid = '';
  int _fsize = 0, _fgot = 0;

  Sig? _ws;
  StreamSubscription? _wsSub;
  RTCPeerConnection? _peer;
  RTCDataChannel? _ctl, _mv, _file;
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
      _ws = await _firstOpen(pc.lan.map((u) => Uri.parse(u)).toList());
      via = 'Wi-Fi';
    } else {
      final Sig ch = pc.relay.startsWith('http') ? PollSig(pc.relay, pc.room) : WsSig(Uri.parse('${pc.relay}/ws?room=${pc.room}&role=phone'));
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
      _ws?.add(jsonEncode({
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

  Future<Sig> _firstOpen(List<Uri> urls) {
    final c = Completer<Sig>();
    var failed = 0;
    for (final u in urls) {
      try {
        final ch = WsSig(u);
        ch.ready.timeout(const Duration(seconds: 2)).then((_) {
          if (!c.isCompleted) {
            c.complete(ch);
          } else {
            ch.close();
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
    _ws?.add(jsonEncode({'t': t, 'sid': _sid, 'data': data, 'mac': pc.hmac('$t\n$_sid\n$data')}));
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
      if (ch.label == 'file') _file = ch;
      ch.onMessage = ch.label == 'file' ? _onFile : (m) => _onData(m.text);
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
      case 'clip':
        Clipboard.setData(ClipboardData(text: (m['s'] as String?) ?? ''));
        note('Copied from PC to phone clipboard');
        break;
      case 'filedone':
        note(m['ok'] == true ? 'Sent to PC (Downloads/Mirrotex)' : 'PC: ${m['err'] ?? 'failed'}');
        xferName = null;
        notifyListeners();
        break;
      case 'info':
        if (m['host'] != null) hostName = m['host'];
        if (m['macs'] is List && (m['macs'] as List).isNotEmpty) {
          pc.macs = List<String>.from(m['macs']);
          Store.update(pc);
        }
        if (m['screens'] != null) screens = List<Map<String, dynamic>>.from(m['screens']);
        if (m['cur'] != null) curScreen = m['cur'];
        if (m['control'] != null) control = m['control'];
        if (m['inj'] != null) injectorOk = m['inj'];
        if (m['awake'] != null) awake = m['awake'] == true;
        notifyListeners();
        break;
    }
  }

  Future<void> _onFile(RTCDataChannelMessage m) async {
    try {
      if (m.isBinary) {
        final out = _fout;
        if (out == null) return;
        await out.writeFrom(m.binary);
        _fgot += m.binary.length;
        if (_fsize > 0) xferPct = _fgot / _fsize;
        notifyListeners();
        return;
      }
      final j = jsonDecode(m.text) as Map<String, dynamic>;
      if (j['t'] == 'file') {
        final name = (j['name'] as String? ?? 'app.apk').split(RegExp(r'[\\/]')).last;
        final size = (j['size'] as num?)?.toInt() ?? 0;
        if (size <= 0 || size > 1024 * 1024 * 1024) {
          send({'t': 'filedone', 'id': j['id'], 'ok': false, 'err': 'File too large (max 1 GB)'});
          return;
        }
        await _closeFile(delete: true);
        final isApk = name.toLowerCase().endsWith('.apk');
        Directory dir = await getTemporaryDirectory();
        if (!isApk) {
          try {
            final d = await getExternalStorageDirectories(type: StorageDirectory.downloads);
            if (d != null && d.isNotEmpty) dir = d.first;
          } catch (_) {}
        }
        _fpath = '${dir.path}/mirrotex-$name';
        _fout = await File(_fpath).open(mode: FileMode.write);
        _fid = j['id'] as String;
        _fsize = size;
        _fgot = 0;
        xferName = name;
        xferPct = 0;
        xferMsg = '';
        notifyListeners();
      } else if (j['t'] == 'fileend' && j['id'] == _fid) {
        final ok = _fgot == _fsize;
        final path = _fpath, name = xferName;
        await _closeFile(delete: !ok);
        send({'t': 'filedone', 'id': _fid, 'ok': ok, if (!ok) 'err': 'incomplete transfer'});
        xferName = null;
        notifyListeners();
        if (ok) {
          final isApk = (name ?? '').toLowerCase().endsWith('.apk');
          if (!isApk) note('Saved $name to phone Downloads');
          final r = await OpenFilex.open(path, type: isApk ? 'application/vnd.android.package-archive' : null);
          if (r.type != ResultType.done) {
            xferMsg = 'Could not open installer for $name: ${r.message}';
            notifyListeners();
          }
        }
      }
    } catch (e) {
      await _closeFile(delete: true);
      xferName = null;
      xferMsg = 'Transfer failed: $e';
      send({'t': 'filedone', 'id': _fid, 'ok': false, 'err': '$e'});
      notifyListeners();
    }
  }

  Timer? _noteT;

  /// A short message shown over the screen for a few seconds.
  void note(String m) {
    xferMsg = m;
    _noteT?.cancel();
    _noteT = Timer(const Duration(seconds: 4), () {
      xferMsg = '';
      notifyListeners();
    });
    notifyListeners();
  }

  /// Phone -> PC file transfer over the direct data channel (saved to Downloads/Mirrotex on the PC).
  Future<void> sendFile(String path, String name) async {
    final ch = _file;
    if (ch == null || ch.state != RTCDataChannelState.RTCDataChannelOpen) {
      note('Not connected');
      return;
    }
    final f = File(path);
    final size = await f.length();
    final id = DateTime.now().microsecondsSinceEpoch.toString();
    xferName = 'Sending $name';
    xferPct = 0;
    notifyListeners();
    ch.bufferedAmountLowThreshold = 1 << 20;
    ch.send(RTCDataChannelMessage(jsonEncode({'t': 'file', 'id': id, 'name': name, 'size': size})));
    var sent = 0;
    final low = StreamController<void>.broadcast();
    ch.onBufferedAmountLow = (_) => low.add(null);
    try {
      await for (final chunk in f.openRead()) {
        for (var i = 0; i < chunk.length; i += 16384) {
          final end = (i + 16384 < chunk.length) ? i + 16384 : chunk.length;
          while ((ch.bufferedAmount ?? 0) > (4 << 20)) {
            await low.stream.first.timeout(const Duration(seconds: 5), onTimeout: () {});
            if (ch.state != RTCDataChannelState.RTCDataChannelOpen) throw 'Disconnected';
          }
          ch.send(RTCDataChannelMessage.fromBinary(Uint8List.fromList(chunk.sublist(i, end))));
          sent += end - i;
        }
        xferPct = size == 0 ? 1 : sent / size;
        notifyListeners();
      }
      ch.send(RTCDataChannelMessage(jsonEncode({'t': 'fileend', 'id': id})));
    } catch (e) {
      xferName = null;
      note('Send failed: $e');
    } finally {
      ch.onBufferedAmountLow = null;
      await low.close();
    }
  }

  void clipGet() => send({'t': 'clipget'});

  /// Saves the current frame of the PC screen as a PNG on the phone.
  Future<void> screenshot() async {
    try {
      final tracks = renderer.srcObject?.getVideoTracks() ?? [];
      if (tracks.isEmpty) {
        note('No video yet');
        return;
      }
      final buf = await tracks.first.captureFrame();
      Directory dir = await getTemporaryDirectory();
      try {
        final d = await getExternalStorageDirectories(type: StorageDirectory.pictures);
        if (d != null && d.isNotEmpty) dir = d.first;
      } catch (_) {}
      final f = File('${dir.path}/mirrotex-${DateTime.now().millisecondsSinceEpoch}.png');
      await f.writeAsBytes(buf.asUint8List());
      note('Screenshot saved: ${f.path.split(RegExp(r'[\\/]')).last}');
      await OpenFilex.open(f.path, type: 'image/png');
    } catch (e) {
      note('Screenshot failed: $e');
    }
  }

  Future<void> _closeFile({bool delete = false}) async {
    final o = _fout;
    _fout = null;
    try {
      await o?.close();
      if (delete && _fpath.isNotEmpty) await File(_fpath).delete();
    } catch (_) {}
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

  /// Ask the PC to keep itself awake (works over mobile data too, via the relay).
  void setAwake(bool on) {
    awake = on;
    notifyListeners();
    send({'t': 'awake', 'on': on});
    note(on ? 'PC will stay awake' : 'PC may sleep again');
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
      _ws?.add(jsonEncode({'t': 'bye', 'sid': _sid}));
    } catch (_) {}
    await _wsSub?.cancel();
    try {
      await _ws?.close();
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
