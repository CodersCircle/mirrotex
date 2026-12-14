import 'dart:math' as math;
import 'package:file_picker/file_picker.dart';
import 'package:flutter/gestures.dart';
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
  final _hwFocus = FocusNode(debugLabel: 'hardware-keys');
  bool _showKeys = true, _kbOpen = false, _full = false, _ctrl = false, _alt = false, _shift = false;
  // gesture state
  final Map<int, Offset> _ptr = {};
  Offset? _start;
  DateTime? _t0;
  bool _dragging = false, _moved = false, _twoFinger = false, _padGesture = false;
  Offset _lastScroll = Offset.zero;
  Size _box = Size.zero;
  Offset _cursor = const Offset(.5, .5); // position on the remote screen, 0..1
  bool _trackpad = false; // false = direct touch (1:1), true = relative cursor
  Offset? _tapAt;
  DateTime _lastTap = DateTime.fromMillisecondsSinceEpoch(0);
  // zoom (pinch only): _zoom >= 1, _vc = the part of the view (0..1, "content" space) shown in the middle
  double _zoom = 1;
  Offset _vc = const Offset(.5, .5);
  double _pinchD = 0;
  bool _pinching = false;

  @override
  void initState() {
    super.initState();
    WakelockPlus.enable();
    SystemChrome.setPreferredOrientations(DeviceOrientation.values);
    s.renderer.onResize = () => mounted ? setState(() {}) : null;
    s.addListener(() => mounted ? setState(() {}) : null);
    s.start();
  }

  @override
  void dispose() {
    WakelockPlus.disable();
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
    s.close();
    _kb.dispose();
    _kbFocus.dispose();
    _hwFocus.dispose();
    super.dispose();
  }

  // ---------------------------------------------------------------- geometry
  /// The rectangle (in view pixels) the remote screen really occupies inside the box (the video is letter-boxed).
  Rect get _vr {
    var vw = s.renderer.videoWidth.toDouble(), vh = s.renderer.videoHeight.toDouble();
    if (vw <= 0 || vh <= 0) {
      for (final m in s.screens) {
        if (m['i'] == s.curScreen) {
          vw = ((m['w'] ?? 0) as num).toDouble();
          vh = ((m['h'] ?? 0) as num).toDouble();
        }
      }
    }
    if (vw <= 0 || vh <= 0 || _box.isEmpty) return Offset.zero & _box;
    final k = math.min(_box.width / vw, _box.height / vh);
    final w = vw * k, h = vh * k;
    return Rect.fromLTWH((_box.width - w) / 2, (_box.height - h) / 2, w, h);
  }

  /// View pixel -> position on the remote screen (0..1), taking zoom + letter-boxing into account.
  Offset _norm(Offset p) {
    final u = Offset(_vc.dx + (p.dx / _box.width - .5) / _zoom, _vc.dy + (p.dy / _box.height - .5) / _zoom);
    final r = _vr;
    return Offset(((u.dx * _box.width - r.left) / r.width).clamp(0.0, 1.0), ((u.dy * _box.height - r.top) / r.height).clamp(0.0, 1.0));
  }

  Offset _uOf(Offset p) => Offset(_vc.dx + (p.dx / _box.width - .5) / _zoom, _vc.dy + (p.dy / _box.height - .5) / _zoom);

  /// Remote position -> where it appears in the view (0..1 of the box).
  Offset _toView(Offset n) {
    final r = _vr;
    final u = Offset((r.left + n.dx * r.width) / _box.width, (r.top + n.dy * r.height) / _box.height);
    return Offset((u.dx - _vc.dx) * _zoom + .5, (u.dy - _vc.dy) * _zoom + .5);
  }

  void _clampView() {
    final h = .5 / _zoom;
    _vc = Offset(_vc.dx.clamp(h, 1 - h), _vc.dy.clamp(h, 1 - h));
  }

  void _setZoom(double z, {required Offset around}) {
    _zoom = z.clamp(1.0, 5.0);
    if (_zoom <= 1.001) {
      _zoom = 1;
      _vc = const Offset(.5, .5);
    } else {
      _vc = around;
      _clampView();
    }
    setState(() {});
  }

  /// Keep the cursor inside the visible part while zoomed in.
  void _follow() {
    if (_zoom <= 1) return;
    final v = _toView(_cursor);
    var dx = 0.0, dy = 0.0;
    if (v.dx < .12) dx = (v.dx - .12) / _zoom;
    if (v.dx > .88) dx = (v.dx - .88) / _zoom;
    if (v.dy < .12) dy = (v.dy - .12) / _zoom;
    if (v.dy > .88) dy = (v.dy - .88) / _zoom;
    if (dx != 0 || dy != 0) {
      _vc += Offset(dx, dy);
      _clampView();
    }
  }

  // ---------------------------------------------------------------- pointer handling
  bool get _relative => _trackpad || _padGesture;

  void _down(PointerDownEvent e, {bool pad = false}) {
    if (e.kind == PointerDeviceKind.mouse) {
      // a real mouse connected to the phone: behave like one (direct, 1:1)
      _cursor = _norm(e.localPosition);
      s.send({'t': 'down', 'b': e.buttons & kSecondaryButton != 0 ? 'right' : 'left', 'x': _cursor.dx, 'y': _cursor.dy});
      _dragging = true;
      return;
    }
    _ptr[e.pointer] = e.localPosition;
    if (_ptr.length == 1) {
      _padGesture = pad;
      _start = e.localPosition;
      _t0 = DateTime.now();
      _moved = false;
      _dragging = false;
      _twoFinger = false;
      if (!_relative) {
        _cursor = _norm(e.localPosition);
        s.send({'t': 'move', 'x': _cursor.dx, 'y': _cursor.dy});
        _follow();
      }
    } else if (_ptr.length == 2) {
      _twoFinger = true;
      _pinching = false;
      _lastScroll = _mid();
      final pts = _ptr.values.toList();
      _pinchD = (pts[0] - pts[1]).distance;
    }
  }

  Offset _mid() => _ptr.values.reduce((a, b) => a + b) / _ptr.length.toDouble();

  void _move(PointerMoveEvent e) {
    if (e.kind == PointerDeviceKind.mouse) {
      _cursor = _norm(e.localPosition);
      s.move(_cursor.dx, _cursor.dy);
      setState(() {});
      return;
    }
    final prev = _ptr[e.pointer];
    if (prev == null) return;
    _ptr[e.pointer] = e.localPosition;
    if (_twoFinger && _ptr.length >= 2) {
      final pts = _ptr.values.toList();
      final dist = (pts[0] - pts[1]).distance;
      if (!_padGesture && _pinchD > 0 && ((dist / _pinchD) - 1).abs() > .04) {
        // pinch = zoom in / out
        _pinching = true;
        _moved = true;
        _setZoom(_zoom * dist / _pinchD, around: _uOf(_mid()));
        _pinchD = dist;
        _lastScroll = _mid();
        return;
      }
      if (_pinching) return;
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
    if (!_moved && (e.localPosition - _start!).distance > 10) _moved = true;
    if (!_moved) return;
    // long-press then drag = hold the left button (select text, move windows)
    if (!_dragging && _t0 != null && DateTime.now().difference(_t0!).inMilliseconds > 450 && (e.localPosition - _start!).distance < 24) {
      _dragging = true;
      HapticFeedback.mediumImpact();
      s.send({'t': 'down', 'b': 'left'});
    }
    final r = _vr;
    if (_relative) {
      // Natural speed: about 650 dp of finger travel crosses the whole PC screen at a slow pace, with gentle acceleration for
      // quick flicks (like a laptop trackpad). Independent of the pad/view size; finer when zoomed in.
      const ref = 650.0;
      final accel = 1 + (d.distance / 9).clamp(0.0, 1.8);
      final fx = accel / (ref * _zoom);
      final fy = accel / (ref * (r.height / r.width) * _zoom);
      _cursor = Offset((_cursor.dx + d.dx * fx).clamp(0.0, 1.0), (_cursor.dy + d.dy * fy).clamp(0.0, 1.0));
    } else {
      _cursor = _norm(e.localPosition);
    }
    _follow();
    s.move(_cursor.dx, _cursor.dy);
    setState(() {});
  }

  void _up(PointerUpEvent e) {
    if (e.kind == PointerDeviceKind.mouse) {
      s.send({'t': 'up', 'b': e.buttons & kSecondaryButton != 0 ? 'right' : 'left'});
      _dragging = false;
      return;
    }
    final wasTwo = _twoFinger;
    final fingers = _ptr.length;
    _ptr.remove(e.pointer);
    if (_dragging && _ptr.isEmpty) {
      s.send({'t': 'up', 'b': 'left'});
      _dragging = false;
      return;
    }
    if (_ptr.isNotEmpty) return;
    // Like a real mouse/trackpad: only a quick, still tap clicks. Holding, swiping, scrolling or pinching never clicks.
    final dur = _t0 == null ? 0 : DateTime.now().difference(_t0!).inMilliseconds;
    if (wasTwo && fingers == 2 && !_moved && !_pinching && dur < 260) {
      s.send({'t': 'click', 'b': 'right'}); // two-finger tap = right click
      HapticFeedback.selectionClick();
    } else if (!wasTwo && !_moved && dur < 260) {
      final now = DateTime.now();
      final dbl = _tapAt != null && _start != null && now.difference(_lastTap).inMilliseconds < 300 && (_start! - _tapAt!).distance < 30;
      _lastTap = now;
      _tapAt = _start;
      s.send(dbl ? {'t': 'click', 'b': 'left', 'n': 2} : {'t': 'click', 'b': 'left'});
      if (dbl) _tapAt = null;
    }
    _twoFinger = false;
  }

  void _cancel(PointerCancelEvent e) {
    _ptr.remove(e.pointer);
    if (_dragging) {
      s.send({'t': 'up', 'b': 'left'});
      _dragging = false;
    }
  }

  void _hover(PointerHoverEvent e) {
    if (e.kind != PointerDeviceKind.mouse || !s.control) return;
    _cursor = _norm(e.localPosition);
    s.move(_cursor.dx, _cursor.dy);
    setState(() {});
  }

  void _signal(PointerSignalEvent e) {
    if (e is PointerScrollEvent && s.control) s.send({'t': 'scroll', 'dy': (e.scrollDelta.dy / 40).round(), 'dx': (e.scrollDelta.dx / 40).round()});
  }

  // ---------------------------------------------------------------- keys
  void _key(String k, {List<String> mods = const []}) {
    final m = [...mods, if (_ctrl && !mods.contains('ctrl')) 'ctrl', if (_alt) 'alt', if (_shift) 'shift'];
    s.send({'t': 'key', 'k': k, 'mods': m});
    if (_ctrl || _alt || _shift) setState(() => _ctrl = _alt = _shift = false);
  }

  static final _named = <LogicalKeyboardKey, String>{
    LogicalKeyboardKey.enter: 'Enter',
    LogicalKeyboardKey.numpadEnter: 'Enter',
    LogicalKeyboardKey.backspace: 'Backspace',
    LogicalKeyboardKey.tab: 'Tab',
    LogicalKeyboardKey.escape: 'Escape',
    LogicalKeyboardKey.delete: 'Delete',
    LogicalKeyboardKey.insert: 'Insert',
    LogicalKeyboardKey.home: 'Home',
    LogicalKeyboardKey.end: 'End',
    LogicalKeyboardKey.pageUp: 'PageUp',
    LogicalKeyboardKey.pageDown: 'PageDown',
    LogicalKeyboardKey.arrowUp: 'ArrowUp',
    LogicalKeyboardKey.arrowDown: 'ArrowDown',
    LogicalKeyboardKey.arrowLeft: 'ArrowLeft',
    LogicalKeyboardKey.arrowRight: 'ArrowRight',
    LogicalKeyboardKey.space: 'Space',
    LogicalKeyboardKey.f1: 'F1', LogicalKeyboardKey.f2: 'F2', LogicalKeyboardKey.f3: 'F3', LogicalKeyboardKey.f4: 'F4',
    LogicalKeyboardKey.f5: 'F5', LogicalKeyboardKey.f6: 'F6', LogicalKeyboardKey.f7: 'F7', LogicalKeyboardKey.f8: 'F8',
    LogicalKeyboardKey.f9: 'F9', LogicalKeyboardKey.f10: 'F10', LogicalKeyboardKey.f11: 'F11', LogicalKeyboardKey.f12: 'F12',
  };

  /// A keyboard plugged into the phone (USB / Bluetooth) types straight into the PC. The on-screen keyboard is never opened for it.
  KeyEventResult _hwKey(FocusNode n, KeyEvent e) {
    if (e is KeyUpEvent || !s.control || s.link != Link.live) return KeyEventResult.ignored;
    if (_kbFocus.hasFocus) return KeyEventResult.ignored; // the soft-keyboard text field handles its own typing
    final hk = HardwareKeyboard.instance;
    final named = _named[e.logicalKey];
    final mods = [if (hk.isControlPressed) 'ctrl', if (hk.isAltPressed) 'alt', if (hk.isMetaPressed) 'meta', if (hk.isShiftPressed && (hk.isControlPressed || hk.isAltPressed || hk.isMetaPressed || named != null)) 'shift'];
    if (named != null) {
      s.send({'t': 'key', 'k': named, 'mods': mods});
      return KeyEventResult.handled;
    }
    final label = e.logicalKey.keyLabel;
    if (label.length == 1 && (hk.isControlPressed || hk.isAltPressed || hk.isMetaPressed)) {
      s.send({'t': 'key', 'k': label.toLowerCase(), 'mods': mods});
      return KeyEventResult.handled;
    }
    final ch = e.character;
    if (ch != null && ch.isNotEmpty && ch.codeUnitAt(0) >= 32) {
      s.send({'t': 'text', 's': ch});
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  void _toggleSoftKeyboard() {
    setState(() => _kbOpen = !_kbOpen);
    if (_kbOpen) {
      _kbFocus.requestFocus();
    } else {
      _kbFocus.unfocus();
      SystemChannels.textInput.invokeMethod('TextInput.hide');
      _hwFocus.requestFocus();
    }
  }

  Future<void> _pickFile() async {
    final f = await FilePicker.pickFile();
    if (f == null || f.path == null) return;
    await s.sendFile(f.path!, f.name);
  }

  Future<void> _phoneClipToPc() async {
    final d = await Clipboard.getData(Clipboard.kTextPlain);
    final t = d?.text ?? '';
    if (t.isEmpty) {
      s.note('Phone clipboard is empty');
      return;
    }
    s.send({'t': 'text', 's': t});
    s.note('Pasted phone clipboard on PC');
  }

  void _pcClipToPhone() {
    _key('c', mods: ['ctrl']);
    Future.delayed(const Duration(milliseconds: 250), s.clipGet);
  }

  // ---------------------------------------------------------------- widgets
  Widget _chip(String label, VoidCallback f, {bool on = false, IconData? icon}) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 5),
        child: Material(
          color: on ? const Color(0xFF7B45F6) : const Color(0xFF22222C),
          borderRadius: BorderRadius.circular(8),
          child: InkWell(
            borderRadius: BorderRadius.circular(8),
            onTap: f,
            child: Container(
              constraints: const BoxConstraints(minWidth: 40),
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
              child: Row(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
                if (icon != null) ...[Icon(icon, size: 16), const SizedBox(width: 5)],
                Text(label, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
              ]),
            ),
          ),
        ),
      );

  Widget get _sep => const Padding(padding: EdgeInsets.symmetric(horizontal: 5, vertical: 12), child: VerticalDivider(width: 1, color: Colors.white24));


  Widget _cell(String label, VoidCallback f, {bool on = false}) => Padding(
        padding: const EdgeInsets.all(2),
        child: Material(
          color: on ? const Color(0xFF7B45F6) : const Color(0xFF22222C),
          borderRadius: BorderRadius.circular(7),
          child: InkWell(borderRadius: BorderRadius.circular(7), onTap: f, child: Center(child: FittedBox(fit: BoxFit.scaleDown, child: Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Text(label, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)))))),
        ),
      );

  /// Core keys a phone keyboard lacks (shown as a small two-column block in landscape).
  List<Widget> _mainKeys(Widget Function(String, VoidCallback, {bool on}) w) {
    Widget k(String l, String key, {List<String> mods = const []}) => w(l, () => _key(key, mods: mods), on: false);
    return [
      w('Ctrl', () => setState(() => _ctrl = !_ctrl), on: _ctrl),
      w('Alt', () => setState(() => _alt = !_alt), on: _alt),
      w('Shift', () => setState(() => _shift = !_shift), on: _shift),
      k('Win', 'Meta'),
      k('Esc', 'Escape'), k('Tab', 'Tab'), k('Enter', 'Enter'), k('Back', 'Backspace'), k('Del', 'Delete'), k('Space', 'Space'),
      k('↑', 'ArrowUp'), k('↓', 'ArrowDown'), k('←', 'ArrowLeft'), k('→', 'ArrowRight'),
      k('Home', 'Home'), k('End', 'End'), k('PgUp', 'PageUp'), k('PgDn', 'PageDown'), k('Ins', 'Insert'),
    ];
  }

  /// Shortcuts and function keys.
  List<Widget> _otherKeys(Widget Function(String, VoidCallback, {bool on}) w) {
    Widget k(String l, String key, {List<String> mods = const []}) => w(l, () => _key(key, mods: mods), on: false);
    return [
      k('Copy', 'c', mods: ['ctrl']), k('Paste', 'v', mods: ['ctrl']), k('Cut', 'x', mods: ['ctrl']), k('Undo', 'z', mods: ['ctrl']), k('Redo', 'y', mods: ['ctrl']),
      k('Select all', 'a', mods: ['ctrl']), k('Save', 's', mods: ['ctrl']), k('Find', 'f', mods: ['ctrl']),
      k('Palette', 'p', mods: ['ctrl', 'shift']), k('Quick open', 'p', mods: ['ctrl']), k('Terminal', '`', mods: ['ctrl']), k('Sidebar', 'b', mods: ['ctrl']),
      k('Chat', 'i', mods: ['ctrl']), k('Comment', '/', mods: ['ctrl']), k('Close tab', 'w', mods: ['ctrl']), k('New tab', 't', mods: ['ctrl']),
      k('Alt+Tab', 'Tab', mods: ['alt']), k('Win+D', 'd', mods: ['meta']), k('Win+L', 'l', mods: ['meta']), k('Alt+F4', 'F4', mods: ['alt']), k('Ctrl+Alt+T', 't', mods: ['ctrl', 'alt']),
      for (var i = 1; i <= 12; i++) k('F$i', 'F$i'),
    ];
  }

  /// Portrait: everything in one sideways-scrolling row.
  List<Widget> _keyItems() => [..._mainKeys((l, f, {bool on = false}) => _chip(l, f, on: on)), _sep, ..._otherKeys((l, f, {bool on = false}) => _chip(l, f, on: on))];

  /// Tools: on-screen keyboard, screenshot, file share, clipboard.
  List<Widget> _toolItems() => [
        _chip(_kbOpen ? 'Hide keyboard' : 'Keyboard', _toggleSoftKeyboard, on: _kbOpen, icon: Icons.keyboard_rounded),
        _chip('Screenshot', s.screenshot, icon: Icons.screenshot_rounded),
        _chip('Send file', _pickFile, icon: Icons.upload_file_rounded),
        _chip('Phone clip → PC', _phoneClipToPc, icon: Icons.content_paste_go_rounded),
        _chip('PC → phone clip', _pcClipToPhone, icon: Icons.copy_rounded),
        _chip(s.awake ? 'PC awake: ON' : 'Keep PC awake', () => s.setAwake(!s.awake), on: s.awake, icon: Icons.bedtime_off_rounded),
      ];

  Widget _row(List<Widget> items, {double h = 44}) => Container(
        height: h,
        color: const Color(0xFF0B0B10),
        child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 4), children: items),
      );

  /// Small relative trackpad shown between the key row and the on-screen keyboard.
  Widget _pad() => Container(
        margin: const EdgeInsets.fromLTRB(8, 4, 8, 4),
        decoration: BoxDecoration(color: const Color(0xFF15151C), borderRadius: BorderRadius.circular(12), border: Border.all(color: Colors.white12)),
        child: Column(children: [
          Expanded(
            child: Listener(
              behavior: HitTestBehavior.opaque,
              onPointerDown: (e) => _down(e, pad: true),
              onPointerMove: _move,
              onPointerUp: _up,
              onPointerCancel: _cancel,
              child: const Center(child: Text('TRACKPAD', style: TextStyle(fontSize: 11, color: Colors.white24, letterSpacing: 1.4))),
            ),
          ),
          SizedBox(
            height: 38,
            child: Row(children: [
              for (final b in const [['Left', 'left'], ['Middle', 'middle'], ['Right', 'right']])
                Expanded(
                  child: InkWell(
                    onTap: () => s.send({'t': 'click', 'b': b[1]}),
                    child: Container(
                      alignment: Alignment.center,
                      decoration: const BoxDecoration(border: Border(top: BorderSide(color: Colors.white12), right: BorderSide(color: Colors.white10))),
                      child: Text(b[0], style: const TextStyle(fontSize: 12, color: Colors.white60)),
                    ),
                  ),
                ),
            ]),
          ),
        ]),
      );

  Widget _screenView(bool live) => LayoutBuilder(builder: (ctx, c) {
        _box = Size(c.maxWidth, c.maxHeight);
        return Stack(children: [
          Positioned.fill(
            child: ClipRect(
              child: Transform(
                alignment: Alignment.topLeft,
                transform: Matrix4.identity()
                  ..translateByDouble((.5 - _vc.dx * _zoom) * _box.width, (.5 - _vc.dy * _zoom) * _box.height, 0, 1)
                  ..scaleByDouble(_zoom, _zoom, 1, 1),
                child: RTCVideoView(s.renderer, objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitContain, placeholderBuilder: (_) => const SizedBox()),
              ),
            ),
          ),
          if (!live)
            Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
              if (s.link != Link.failed) const CircularProgressIndicator() else const Icon(Icons.wifi_off_rounded, size: 40, color: Colors.white54),
              const SizedBox(height: 14),
              Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Text(_status, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70))),
              if (s.link == Link.failed) const Padding(padding: EdgeInsets.all(10), child: Text('Make sure Mirrotex is running on your PC.\nRetrying automatically…', textAlign: TextAlign.center, style: TextStyle(color: Colors.white38, fontSize: 12))),
            ])),
          if (s.xferName != null || s.xferMsg.isNotEmpty)
            Positioned(
              left: 12,
              right: 12,
              bottom: 12,
              child: IgnorePointer(
                child: Material(
                  color: const Color(0xEE22222C),
                  borderRadius: BorderRadius.circular(12),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: s.xferName != null
                        ? Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text('${s.xferName!.startsWith('Sending') ? s.xferName : 'Receiving ${s.xferName} from your PC'} — ${(s.xferPct * 100).round()}%', style: const TextStyle(fontSize: 13)),
                            const SizedBox(height: 8),
                            LinearProgressIndicator(value: s.xferPct),
                          ])
                        : Text(s.xferMsg, style: const TextStyle(fontSize: 13)),
                  ),
                ),
              ),
            ),
          if (live && !s.control) const Positioned(top: 8, left: 0, right: 0, child: Center(child: Chip(label: Text('View only — enable control on the PC')))),
          if (live && s.control && !s.injectorOk) const Positioned(top: 8, left: 0, right: 0, child: Center(child: Chip(label: Text('PC input unavailable (check OS permissions)')))),
          Positioned.fill(
            child: Listener(
              behavior: HitTestBehavior.opaque,
              onPointerDown: s.control ? (e) => _down(e) : null,
              onPointerMove: s.control ? _move : null,
              onPointerUp: s.control ? _up : null,
              onPointerHover: _hover,
              onPointerSignal: _signal,
              onPointerCancel: _cancel,
              child: _trackpad && live ? CustomPaint(painter: _CursorPainter(_toView(_cursor))) : const SizedBox.expand(),
            ),
          ),
          if (_full)
            Positioned(
              top: 6,
              right: 6,
              child: Material(
                color: const Color(0x8822222C),
                shape: const CircleBorder(),
                child: InkWell(customBorder: const CircleBorder(), onTap: _toggleFull, child: const Padding(padding: EdgeInsets.all(8), child: Icon(Icons.fullscreen_exit_rounded, size: 20))),
              ),
            ),
        ]);
      });

  void _toggleFull() {
    setState(() => _full = !_full);
    SystemChrome.setEnabledSystemUIMode(_full ? SystemUiMode.immersiveSticky : SystemUiMode.edgeToEdge);
    if (_full) {
      _kbFocus.unfocus();
      _kbOpen = false;
    }
  }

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
          IconButton(tooltip: _trackpad ? 'Trackpad mode (relative)' : 'Touch mode (1:1)', icon: Icon(_trackpad ? Icons.mouse_rounded : Icons.touch_app_rounded), onPressed: () => setState(() => _trackpad = !_trackpad)),
          PopupMenuButton<int>(
            icon: const Icon(Icons.speed_rounded),
            onSelected: s.quality,
            itemBuilder: (_) => const [PopupMenuItem(value: 2500, child: Text('Data saver')), PopupMenuItem(value: 6000, child: Text('Balanced')), PopupMenuItem(value: 12000, child: Text('Sharp (Wi-Fi)'))],
          ),
          IconButton(tooltip: 'Full screen', icon: const Icon(Icons.fullscreen_rounded), onPressed: _toggleFull),
          IconButton(tooltip: 'Keys', icon: Icon(_showKeys ? Icons.keyboard_hide_rounded : Icons.keyboard_rounded), onPressed: () => setState(() => _showKeys = !_showKeys)),
        ]),
      );

  Widget _typingField() => SizedBox(
        height: 40,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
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
      );

  @override
  Widget build(BuildContext context) {
    final live = s.link == Link.live;
    final keys = _showKeys && live && s.control && !_full;
    return Scaffold(
      backgroundColor: Colors.black,
      resizeToAvoidBottomInset: true,
      body: SafeArea(
        child: Focus(
          focusNode: _hwFocus,
          autofocus: true,
          onKeyEvent: _hwKey,
          child: OrientationBuilder(builder: (ctx, o) {
            if (o == Orientation.landscape) {
              // [ screen ]  [ small 2-column key block ]  [ square trackpad + tools & other keys underneath ]
              final w = MediaQuery.of(ctx).size.width;
              final padW = (w * .27).clamp(170.0, 260.0);
              return Column(children: [
                if (!_full) _header(live),
                Expanded(
                  child: Row(children: [
                    Expanded(child: _screenView(live)),
                    if (keys)
                      Container(
                        width: 128,
                        color: const Color(0xFF0B0B10),
                        child: GridView(
                          padding: const EdgeInsets.all(4),
                          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, mainAxisExtent: 38),
                          children: _mainKeys(_cell),
                        ),
                      ),
                    if (keys)
                      Container(
                        width: padW,
                        color: const Color(0xFF0B0B10),
                        child: Column(children: [
                          if (_kbOpen) _typingField(),
                          SizedBox(width: padW, height: padW, child: _pad()),
                          Expanded(
                            child: SingleChildScrollView(
                              padding: const EdgeInsets.all(4),
                              child: Wrap(children: [..._toolItems(), ..._otherKeys((l, f, {bool on = false}) => _chip(l, f, on: on))]),
                            ),
                          ),
                        ]),
                      ),
                  ]),
                ),
              ]);
            }
            // portrait: screen, keys, big trackpad, then tools (screenshot, file share, clipboard…)
            return Column(children: [
              if (!_full) _header(live),
              Expanded(flex: 5, child: _screenView(live)),
              if (keys) _row(_keyItems(), h: 44),
              if (keys && _kbOpen) _typingField(),
              if (keys) Expanded(flex: 4, child: _pad()),
              if (keys) _row(_toolItems(), h: 46),
            ]);
          }),
        ),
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
      ..lineTo(o.dx + 8, o.dy + 12)
      ..lineTo(o.dx + 14, o.dy + 12)
      ..close();
    c.drawPath(path, Paint()..color = Colors.white);
    c.drawPath(path, Paint()
      ..color = Colors.black
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2);
  }

  @override
  bool shouldRepaint(_CursorPainter o) => o.p != p;
}
