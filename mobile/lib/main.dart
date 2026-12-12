import 'dart:async';
import 'package:app_links/app_links.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'models.dart';
import 'remote_screen.dart';
import 'scan_screen.dart';

const kPrimary = Color(0xFF7B45F6);

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(SystemUiOverlayStyle.light);
  runApp(const MirrotexApp());
}

class MirrotexApp extends StatelessWidget {
  const MirrotexApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Mirrotex Remote',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          brightness: Brightness.dark,
          useMaterial3: true,
          colorScheme: ColorScheme.fromSeed(seedColor: kPrimary, brightness: Brightness.dark, primary: kPrimary),
          scaffoldBackgroundColor: const Color(0xFF0B0B10),
          cardColor: const Color(0xFF15151D),
        ),
        home: const Home(),
      );
}

class Home extends StatefulWidget {
  const Home({super.key});
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> {
  List<Pc> pcs = [];
  String _ver = '';
  StreamSubscription? _links;

  @override
  void initState() {
    super.initState();
    _load();
    PackageInfo.fromPlatform().then((i) {
      if (mounted) setState(() => _ver = 'v${i.version} (${i.buildNumber})');
    });
    final al = AppLinks();
    al.getInitialLink().then((u) => u == null ? null : _pair(u.toString()));
    _links = al.uriLinkStream.listen((u) => _pair(u.toString()));
  }

  @override
  void dispose() {
    _links?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    final l = await Store.load();
    if (mounted) setState(() => pcs = l);
  }

  Future<void> _pair(String code) async {
    final pc = Pc.parse(code);
    if (pc == null) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('That is not a Mirrotex pairing code')));
      return;
    }
    pcs.removeWhere((p) => p.id == pc.id);
    pcs.insert(0, pc);
    await Store.save(pcs);
    if (mounted) {
      setState(() {});
      _open(pc);
    }
  }

  void _open(Pc pc) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => RemoteScreen(pc: pc)));
    await Store.save(pcs);
    if (mounted) setState(() {});
  }

  Future<void> _scan() async {
    final code = await Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => const ScanScreen()));
    if (code != null) _pair(code);
  }

  Future<void> _paste() async {
    final c = TextEditingController();
    final code = await showDialog<String>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('Paste pairing link'),
        content: TextField(controller: c, autofocus: true, decoration: const InputDecoration(hintText: 'mirrotex://pair?d=…')),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(context, c.text), child: const Text('Pair'))],
      ),
    );
    if (code != null && code.trim().isNotEmpty) _pair(code);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          title: const Row(children: [Icon(Icons.desktop_windows_rounded, color: kPrimary), SizedBox(width: 10), Text('Mirrotex Remote', style: TextStyle(fontWeight: FontWeight.w700))]),
          bottom: _ver.isEmpty ? null : PreferredSize(preferredSize: const Size.fromHeight(18), child: Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(_ver, style: const TextStyle(fontSize: 11, color: Colors.white38)))),
          actions: [IconButton(tooltip: 'Paste pairing link', onPressed: _paste, icon: const Icon(Icons.link_rounded))],
        ),
        body: pcs.isEmpty
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(28),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Container(
                      padding: const EdgeInsets.all(22),
                      decoration: BoxDecoration(color: kPrimary.withValues(alpha: .16), borderRadius: BorderRadius.circular(28)),
                      child: const Icon(Icons.screen_share_rounded, size: 46, color: kPrimary),
                    ),
                    const SizedBox(height: 22),
                    const Text('Control your PC from here', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 8),
                    const Text('Open Mirrotex on your computer → More → Phone remote → Pair a new phone, then scan the QR code.\nWorks on Wi-Fi and over the internet.', textAlign: TextAlign.center, style: TextStyle(color: Colors.white60, height: 1.4)),
                    const SizedBox(height: 26),
                    FilledButton.icon(onPressed: _scan, icon: const Icon(Icons.qr_code_scanner_rounded), label: const Text('Scan QR code')),
                  ]),
                ),
              )
            : ListView(padding: const EdgeInsets.all(14), children: [
                for (final pc in pcs)
                  Card(
                    margin: const EdgeInsets.only(bottom: 10),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                    child: ListTile(
                      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                      leading: const CircleAvatar(backgroundColor: Color(0x337B45F6), child: Icon(Icons.computer_rounded, color: kPrimary)),
                      title: Text(pc.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text(pc.last == null ? 'Tap to connect' : 'Last used ${_ago(pc.last!)}'),
                      trailing: PopupMenuButton<String>(
                        onSelected: (v) async {
                          if (v == 'rm') {
                            pcs.remove(pc);
                            await Store.save(pcs);
                            setState(() {});
                          }
                        },
                        itemBuilder: (_) => const [PopupMenuItem(value: 'rm', child: Text('Forget this PC'))],
                      ),
                      onTap: () => _open(pc),
                    ),
                  ),
              ]),
        floatingActionButton: pcs.isEmpty ? null : FloatingActionButton.extended(onPressed: _scan, icon: const Icon(Icons.qr_code_scanner_rounded), label: const Text('Add PC')),
      );
}

String _ago(DateTime t) {
  final d = DateTime.now().difference(t);
  if (d.inMinutes < 1) return 'just now';
  if (d.inHours < 1) return '${d.inMinutes} min ago';
  if (d.inDays < 1) return '${d.inHours} h ago';
  return '${d.inDays} d ago';
}
