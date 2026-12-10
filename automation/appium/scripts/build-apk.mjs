#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const slotArg = args.length === 0 ? process.env.QA_SLOT ?? '4' : args[1];
const slot = Number(slotArg);
if ((args.length && (args.length !== 2 || args[0] !== '--slot')) ||
    !/^\d+$/.test(slotArg ?? '') || slot > Math.floor((65_535 - 9099) / 10)) {
  console.error('Usage: node scripts/build-apk.mjs [--slot N], where N is a nonnegative QA slot with valid ports');
  process.exit(2);
}

const cwd = fileURLToPath(new URL('../../../mobile/', import.meta.url));
const flutterArgs = [
  'build', 'apk', '--debug',
  `--dart-define=QA_FIREBASE_EMULATOR=10.0.2.2:${9099 + slot * 10}`,
  `--dart-define=API_BASE_URL=http://10.0.2.2:${5100 + slot * 10}/api`,
  '--dart-define=MG_DEV_SCREENSHOTS=true',
];
const windows = process.platform === 'win32';
// The Windows Flutter launcher is a batch file. The arguments are fixed except for validated port numbers.
const result = spawnSync(
  windows ? process.env.ComSpec || 'cmd.exe' : 'flutter',
  windows ? ['/d', '/c', 'flutter.bat', ...flutterArgs] : flutterArgs,
  { cwd, stdio: 'inherit', windowsHide: true },
);
if (result.error) console.error(result.error.message);
if (result.status !== 0) process.exit(result.status || 1);

const apk = new URL('build/app/outputs/flutter-apk/app-debug.apk', new URL('../../../mobile/', import.meta.url));
if (!existsSync(apk)) {
  console.error('Flutter reported success but did not write app-debug.apk');
  process.exit(1);
}
console.log(fileURLToPath(apk));
