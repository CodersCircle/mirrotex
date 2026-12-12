<?php
/**
 * Mirrotex relay (HTTP long-poll edition) — works on ordinary PHP shared hosting, no Node/WebSocket needed.
 * It only carries small, HMAC-signed signalling messages between a PC (role=host) and a phone (role=phone).
 * Video and input never touch this server (they go peer-to-peer over WebRTC).
 *
 *   GET  ?room=<32 hex>&role=host|phone&act=poll&after=<id>   -> {peer, msgs:[{id,m}], last}
 *   POST ?room=<32 hex>&role=host|phone&act=send  (body = message text)
 */
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: content-type');
header('Cache-Control: no-store');
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { exit; }

$room = $_GET['room'] ?? ''; $role = $_GET['role'] ?? ''; $act = $_GET['act'] ?? 'poll';
if (!preg_match('/^[a-f0-9]{32}$/', $room) || !in_array($role, ['host', 'phone'], true)) {
  echo json_encode(['name' => 'mirrotex-relay', 'ok' => true, 'transport' => 'http-poll']); exit;
}
$other = $role === 'host' ? 'phone' : 'host';
$dir = __DIR__ . '/data';
if (!is_dir($dir)) { @mkdir($dir, 0700, true); @file_put_contents($dir . '/.htaccess', "Require all denied\nDeny from all\n"); }
$file = "$dir/$room.json";
const TTL = 900, PEER_WINDOW = 45, MAX_MSG = 65536, MAX_Q = 200;

// occasional cleanup of abandoned rooms
if (mt_rand(1, 40) === 1) { foreach (glob("$dir/*.json") ?: [] as $f) { if (filemtime($f) < time() - TTL) @unlink($f); } }

function with_state($file, $fn) {
  $h = fopen($file, 'c+'); if (!$h) { http_response_code(500); exit; }
  flock($h, LOCK_EX);
  $raw = stream_get_contents($h); $s = json_decode($raw ?: '', true);
  if (!is_array($s)) { $s = ['seq' => 0, 'seen' => ['host' => 0, 'phone' => 0], 'q' => ['host' => [], 'phone' => []]]; }
  $res = $fn($s);
  ftruncate($h, 0); rewind($h); fwrite($h, json_encode($s)); fflush($h); flock($h, LOCK_UN); fclose($h);
  return $res;
}

if ($act === 'status') { // is the PC online? (does not touch presence or queues)
  $st = is_file($file) ? json_decode(file_get_contents($file), true) : null;
  echo json_encode(['host' => is_array($st) && (time() - ($st['seen']['host'] ?? 0)) < PEER_WINDOW]); exit;
}

if ($act === 'send') {
  $body = file_get_contents('php://input', false, null, 0, MAX_MSG + 1);
  if ($body === '' || strlen($body) > MAX_MSG) { http_response_code(400); echo json_encode(['ok' => false]); exit; }
  with_state($file, function (&$s) use ($role, $other, $body) {
    $s['seen'][$role] = time(); $s['seq']++;
    $s['q'][$other][] = ['id' => $s['seq'], 'm' => $body, 't' => time()];
    $s['q'][$other] = array_slice($s['q'][$other], -MAX_Q);
  });
  echo json_encode(['ok' => true]); exit;
}

// poll: hold the request open up to ~20s until something arrives
$after = (int)($_GET['after'] ?? 0); $wait = min(25, max(0, (int)($_GET['wait'] ?? 20)));
set_time_limit($wait + 15);
$deadline = microtime(true) + $wait; $first = true; $out = null;
do {
  $out = with_state($file, function (&$s) use ($role, $other, $after, &$first) {
    $s['seen'][$role] = time();
    $s['q'][$role] = array_values(array_filter($s['q'][$role], fn($x) => $x['t'] > time() - 120));
    $msgs = array_values(array_filter($s['q'][$role], fn($x) => $x['id'] > $after));
    return ['peer' => (time() - ($s['seen'][$other] ?? 0)) < PEER_WINDOW, 'msgs' => array_map(fn($x) => ['id' => $x['id'], 'm' => $x['m']], $msgs), 'last' => $s['seq']];
  });
  if ($out['msgs'] || $first && $wait === 0) break;
  $first = false;
  if (microtime(true) >= $deadline) break;
  usleep(300000);
  if (connection_aborted()) exit;
} while (true);
echo json_encode($out);
