// Build the phone app with a NEW version every time:
//   name   = root package.json version (e.g. 0.2.1)
//   number = mobile/build-number.txt, incremented on every build (Android needs it to grow to accept updates)
// Output: release-apk/Mirrotex-Remote.apk (arm64) + release-apk/version.json
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), mob = path.join(root, 'mobile');
const name = require(path.join(root, 'package.json')).version;
const bnFile = path.join(mob, 'build-number.txt');
const num = (parseInt(fs.existsSync(bnFile) ? fs.readFileSync(bnFile, 'utf8') : '1', 10) || 1) + 1;
fs.writeFileSync(bnFile, String(num));
let pub = fs.readFileSync(path.join(mob, 'pubspec.yaml'), 'utf8').replace(/^version:.*$/m, `version: ${name}+${num}`);
fs.writeFileSync(path.join(mob, 'pubspec.yaml'), pub);
console.log(`Building Mirrotex Remote ${name}+${num}`);
const r = spawnSync('flutter', ['build', 'apk', '--release', '--split-per-abi', '--target-platform', 'android-arm64', `--build-name=${name}`, `--build-number=${num}`], { cwd: mob, stdio: 'inherit', shell: true });
if (r.status) process.exit(r.status);
const out = path.join(root, 'release-apk'); fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(mob, 'build/app/outputs/flutter-apk/app-arm64-v8a-release.apk'), path.join(out, 'Mirrotex-Remote.apk'));
fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ version: name, build: num, date: new Date().toISOString() }, null, 2));
console.log('OK ->', path.join(out, 'Mirrotex-Remote.apk'));
