import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:wakelock_plus/wakelock_plus.dart';
import 'models.dart';
import 'session.dart';

class RemoteScreen extends StatefulWidget {
  const RemoteScreen({super.key, required this.pc});
  final Pc pc;
  @override
  State<RemoteScreen> createState() => _RemoteScreenState();
}

class _RemoteScreenState extends State<RemoteScreen> {
  late final Session s = Session(widget.pc);
  final _kb = TextEditingController();
  final _kbFocus = FocusNode();
  bool _showKeys = true, _kbOpen = false, _ctrl = false, _alt = false, _shift = false;
  // gesture state
  final Map<int, Offset> _ptr = {};
  Offset? _start;
  DateTime? _t0;
  bool _dragging = false, _moved = false, _twoFinger = false;
  Offset _lastScroll = Offset.zero;
  Size _box = Size.zero;
  Offset _cursor = const Offset(.5, .5);
  bool _trackpad = true; // relative cursor (like a laptop trackpad) vs direct touch
  Offset? _tapAt;

  @override
  void initState() {
    super.initState();
    WakelockPlus.enable();
    SystemChrome.setPreferredOrientations(DeviceOrientation.values);
    s.addListener(() => mounted ? setState(() {}) : null);
    s.start();
  }

  @override
  void dispose() {
    WakelockPlus.disable();
    SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
    s.close();
    _kb.dispose();
    _kbFocus.dispose();
    super.dispose();
  }

  Offset _norm(Offset p) => Offset((p.dx / _box.width).clamp(0.0, 1.0), (p.dy / _box.height).clamp(0.0, 1.0));

  void _down(PointerDownEvent e) {
    _ptr[e.pointer] = e.localPosition;
    if (_ptr.length == 1) {
      _start = e.localPosition;
      _t0 = DateTime.now();
      _moved = false;
      _dragging = false;
      _twoFinger = false;
      if (!_trackpad) {
        _cursor = _norm(e.localPosition);
        s.send({'t': 'move', 'x': _cursor.dx, 'y': _cursor.dy});
      }
    } else if (_ptr.length == 2) {
      _twoFinger = true;
      _lastScroll = _mid();
    }
  }

  Offset _mid() => _ptr.values.reduce((a, b) => a + b) / _ptr.length.toDouble();

  void _move(PointerMoveEvent e) {
    final prev = _ptr[e.pointer];
    if (prev == null) return;
    _ptr[e.pointer] = e.localPosition;
    if (_twoFinger && _ptr.length >= 2) {
      final m = _mid();
      final d = m - _lastScroll;
      if (d.distance > 6) {
        _lastScroll = m;
        _moved = true;
        // natural scrolling: dragging up scrolls down
        s.send({'t': 'scroll', 'dy': (-d.dy / 10).round(), 'dx': (-d.dx / 10).round()});
      }
      return;
    }
    final d = e.localPosition - prev;
    if (!_moved && (e.localPosition - _start!).distance > 8) _moved = true;
    if (!_moved) return;
    // long-press then drag = hold the left button (select text, move windows)
    if (!_dragging && _t0 != null && DateTime.now().difference(_t0!).inMilliseconds > 450 && (e.localPosition - _start!).distance < 24) {
      _dragging = true;
      HapticFeedback.mediumImpact();
      s.send({'t': 'down', 'b': 'left'});
    }
    if (_trackpad) {
      // acceleration for fast swipes
      final k = 1 + (d.distance / 14).clamp(0.0, 2.5);
      _cursor = Offset((_cursor.dx + d.dx * k / _box.width).clamp(0.0, 1.0), (_cursor.dy + d.dy * k / _box.height).clamp(0.0, 1.0));
    } else {
      _cursor = _norm(e.localPosition);
    }
    s.move(_cursor.dx, _cursor.dy);
    setState(() {});
  }

  void _up(PointerUpEvent e) {
    final wasTwo = _twoFinger;
    final fingers = _ptr.length;
    _ptr.remove(e.pointer);
    if (_dragging && _ptr.isEmpty) {
      s.send({'t': 'up', 'b': 'left'});
      _dragging = false;
      return;
    }
    if (_ptr.isNotEmpty) return;
    final dur = _t0 == null ? 0 : DateTime.now().difference(_t0!).inMilliseconds;
    if (wasTwo && fingers == 2 && !_moved && dur < 400) {
      s.send({'t': 'click', 'b': 'right'});
      HapticFeedback.selectionClick();
    } else if (!wasTwo && !_moved) {
      if (dur > 450) {
        s.send({'t': 'click', 'b': 'right'});
        HapticFeedback.mediumImpact();
      } else {
        final now = DateTime.now();
        final dbl = _tapAt != null && now.difference(_lastTap).inMilliseconds < 320;
        _lastTap = now;
        _tapAt = e.localPosition;
        s.send(dbl ? {'t': 'click', 'b': 'left', 'n': 2} : {'t': 'click', 'b': 'left'});
        if (dbl) _tapAt = null;
      }
    }
    _twoFinger = false;
  }

  DateTime _lastTap = DateTime.fromMillisecondsSinceEpoch(0);

  void _key(String k, {List<String> mods = const []}) {
    final m = [...mods, if (_ctrl && !mods.contains('ctrl')) 'ctrl', if (_alt) 'alt', if (_shift) 'shift'];
    s.send({'t': 'key', 'k': k, 'mods': m});
    if (_ctrl || _alt || _shift) setState(() => _ctrl = _alt = _shift = false);
  }

  Widget _chip(String label, VoidCallback f, {bool on = false, double? w}) => Padding(
        padding: const EdgeInsets.all(3),
        child: SizedBox(
          width: w,
          child: Material(
            color: on ? const Color(0xFF7B45F6) : const Color(0xFF22222C),
            borderRadius: BorderRadius.circular(10),
            child: InkWell(
              borderRadius: BorderRadius.circular(10),
              onTap: f,
              child: Padding(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11), child: Center(child: Text(label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)))),
            ),
          ),
        ),
      );

  Widget _group(String title, List<Widget> kids) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.fromLTRB(6, 4, 0, 0), child: Text(title, style: const TextStyle(fontSize: 11, color: Colors.white38, letterSpacing: .6))),
          Wrap(children: kids),
        ]),
      );

  /// Keys a phone keyboard does not have: modifiers, arrows, F-keys, navigation and handy combos.
  Widget _keysPanel() {
    Widget k(String l, String key, {List<String> mods = const []}) => _chip(l, () => _key(key, mods: mods));
    return Container(
      color: const Color(0xFF0B0B10),
      child: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(6, 6, 6, 0),
          child: Row(children: [
            _chip(_kbOpen ? 'Hide phone keyboard' : 'Phone keyboard', () {
              setState(() => _kbOpen = !_kbOpen);
              _kbOpen ? _kbFocus.requestFocus() : _kbFocus.unfocus();
            }, on: _kbOpen),
            if (_kbOpen)
              Expanded(
                child: TextField(
                  controller: _kb,
                  focusNode: _kbFocus,
                  autocorrect: false,
                  enableSuggestions: false,
                  textInputAction: TextInputAction.send,
                  decoration: const InputDecoration(hintText: 'Type → sent to PC', border: InputBorder.none, isDense: true),
                  onChanged: (v) {
                    if (v.isEmpty) return;
                    s.send({'t': 'text', 's': v});
                    _kb.clear();
                  },
                  onSubmitted: (_) {
                    _key('Enter');
                    _kbFocus.requestFocus();
                  },
                ),
              ),
          ]),
        ),
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(4, 0, 4, 8),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              _group('MODIFIERS (tap, then a key)', [
                _chip('Ctrl', () => setState(() => _ctrl = !_ctrl), on: _ctrl),
                _chip('Alt', () => setState(() => _alt = !_alt), on: _alt),
                _chip('Shift', () => setState(() => _shift = !_shift), on: _shift),
                k('Win', 'Meta'),
              ]),
              _group('KEYS', [k('Esc', 'Escape'), k('Tab', 'Tab'), k('Enter', 'Enter'), k('Back', 'Backspace'), k('Del', 'Delete'), k('Space', 'Space')]),
              _group('ARROWS & NAVIGATION', [k('↑', 'ArrowUp'), k('↓', 'ArrowDown'), k('←', 'ArrowLeft'), k('→', 'ArrowRight'), k('Home', 'Home'), k('End', 'End'), k('PgUp', 'PageUp'), k('PgDn', 'PageDown'), k('Ins', 'Insert')]),
              _group('EDIT', [
                k('Copy', 'c', mods: ['ctrl']), k('Paste', 'v', mods: ['ctrl']), k('Cut', 'x', mods: ['ctrl']), k('Undo', 'z', mods: ['ctrl']), k('Redo', 'y', mods: ['ctrl']),
                k('Select all', 'a', mods: ['ctrl']), k('Save', 's', mods: ['ctrl']), k('Find', 'f', mods: ['ctrl']),
              ]),
              _group('IDE & AGENT', [
                k('Palette', 'p', mods: ['ctrl', 'shift']), k('Quick open', 'p', mods: ['ctrl']), k('Terminal', '`', mods: ['ctrl']), k('Sidebar', 'b', mods: ['ctrl']),
                k('Chat', 'i', mods: ['ctrl']), k('Comment', '/', mods: ['ctrl']), k('Close tab', 'w', mods: ['ctrl']), k('New tab', 't', mods: ['ctrl']),
              ]),
              _group('WINDOWS', [k('Alt+Tab', 'Tab', mods: ['alt']), k('Win+D', 'd', mods: ['meta']), k('Win+L', 'l', mods: ['meta']), k('Alt+F4', 'F4', mods: ['alt']), k('Ctrl+Alt+T', 't', mods: ['ctrl', 'alt'])]),
              _group('FUNCTION', [for (var i = 1; i <= 12; i++) k('F$i', 'F$i')]),
            ]),
          ),
        ),
      ]),
    );
  }

  Widget _screenView(bool live) => LayoutBuilder(builder: (ctx, c) {
        _box = Size(c.maxWidth, c.maxHeight);
        return Stack(children: [
          Positioned.fill(child: RTCVideoView(s.renderer, objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitContain, placeholderBuilder: (_) => const SizedBox())),
          if (!live)
            Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
              if (s.link != Link.failed) const CircularProgressIndicator() else const Icon(Icons.wifi_off_rounded, size: 40, color: Colors.white54),
              const SizedBox(height: 14),
              Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Text(_status, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70))),
              if (s.link == Link.failed) const Padding(padding: EdgeInsets.all(10), child: Text('Make sure Mirrotex is running on your PC.\nRetrying automatically…', textAlign: TextAlign.center, style: TextStyle(color: Colors.white38, fontSize: 12))),
            ])),
          if (live && !s.control) const Positioned(top: 8, left: 0, right: 0, child: Center(child: Chip(label: Text('View only — enable control on the PC')))),
          if (live && s.control && !s.injectorOk) const Positioned(top: 8, left: 0, right: 0, child: Center(child: Chip(label: Text('PC input unavailable (check OS permissions)')))),
          Positioned.fill(
            child: Listener(
              behavior: HitTestBehavior.opaque,
              onPointerDown: s.control ? _down : null,
              onPointerMove: s.control ? _move : null,
              onPointerUp: s.control ? _up : null,
              onPointerCancel: (e) {
                _ptr.remove(e.pointer);
                if (_dragging) {
                  s.send({'t': 'up', 'b': 'left'});
                  _dragging = false;
                }
              },
              child: _trackpad && live ? CustomPaint(painter: _CursorPainter(_cursor)) : const SizedBox.expand(),
            ),
          ),
        ]);
      });

  Widget _header(bool live) => Container(
        color: const Color(0xFF0B0B10),
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Row(children: [
          IconButton(icon: const Icon(Icons.arrow_back_rounded), onPressed: () => Navigator.pop(context)),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(s.hostName.isEmpty ? widget.pc.name : s.hostName, style: const TextStyle(fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis),
              Text(_status, style: TextStyle(fontSize: 11, color: live ? Colors.greenAccent : Colors.white54), overflow: TextOverflow.ellipsis, maxLines: 1),
            ]),
          ),
          if (s.screens.length > 1)
            PopupMenuButton<int>(
              icon: const Icon(Icons.monitor_rounded),
              onSelected: s.selectScreen,
              itemBuilder: (_) => [for (final m in s.screens) PopupMenuItem(value: m['i'] as int, child: Text('Screen ${(m['i'] as int) + 1}${m['primary'] == true ? ' (main)' : ''}  ${m['w']}×${m['h']}'))],
            ),
          IconButton(tooltip: _trackpad ? 'Trackpad mode' : 'Touch mode', icon: Icon(_trackpad ? Icons.mouse_rounded : Icons.touch_app_rounded), onPressed: () => setState(() => _trackpad = !_trackpad)),
          PopupMenuButton<int>(
            icon: const Icon(Icons.speed_rounded),
            onSelected: s.quality,
            itemBuilder: (_) => const [PopupMenuItem(value: 2500, child: Text('Data saver')), PopupMenuItem(value: 6000, child: Text('Balanced')), PopupMenuItem(value: 12000, child: Text('Sharp (Wi-Fi)'))],
          ),
          IconButton(icon: Icon(_showKeys ? Icons.keyboard_hide_rounded : Icons.keyboard_rounded), onPressed: () => setState(() => _showKeys = !_showKeys)),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    final live = s.link == Link.live;
    final showKeys = _showKeys && live && s.control;
    return Scaffold(
      backgroundColor: Colors.black,
      resizeToAvoidBottomInset: true,
      body: SafeArea(
        child: OrientationBuilder(builder: (ctx, o) {
          if (o == Orientation.landscape) {
            // display on the left, keyboard on the right
            return Column(children: [
              _header(live),
              Expanded(
                child: Row(children: [
                  Expanded(child: _screenView(live)),
                  if (showKeys) SizedBox(width: (MediaQuery.of(ctx).size.width * .38).clamp(260.0, 420.0), child: _keysPanel()),
                ]),
              ),
            ]);
          }
          // portrait: display on top, keyboard below
          return Column(children: [
            _header(live),
            Expanded(flex: 5, child: _screenView(live)),
            if (showKeys) Expanded(flex: 4, child: _keysPanel()),
          ]);
        }),
      ),
    );
  }

  String get _status {
    switch (s.link) {
      case Link.connecting:
        return 'Connecting…';
      case Link.reconnecting:
        return 'Reconnecting…';
      case Link.failed:
        return s.error.isEmpty ? 'Cannot reach PC' : s.error;
      case Link.live:
        return '${s.via}${s.rttMs >= 0 ? ' · ${s.rttMs} ms' : ''}';
      default:
        return '';
    }
  }
}

class _CursorPainter extends CustomPainter {
  _CursorPainter(this.p);
  final Offset p;
  @override
  void paint(Canvas c, Size s) {
    final o = Offset(p.dx * s.width, p.dy * s.height);
    final path = Path()
      ..moveTo(o.dx, o.dy)
      ..lineTo(o.dx, o.dy + 18)
      ..lineTo(o.dx + 5, o.dy + 14)
      ..lineTo(o.dx + 9, o.dy + 21)
      ..lineTo(o.dx + 12, o.dy + 19)
      ..lineTo(o.dx + 8, o.dy + 12.5)
      ..lineTo(o.dx + 14, o.dy + 12)
      ..close();
    c.drawPath(path, Paint()..color = Colors.white);
    c.drawPath(path, Paint()..color = Colors.black..style = PaintingStyle.stroke..strokeWidth = 1.2);
  }

  @override
  bool shouldRepaint(_CursorPainter o) => o.p != p;
}
