#!/usr/bin/env node
// Local emulator for the Appium suite (CI boots its own with reactivecircus/android-emulator-runner).
//
//   node scripts/emulator.mjs create   # AVD mg-qa-34: Android 14 (API 34) Google APIs x86_64, Pixel 6
//   node scripts/emulator.mjs start    # boots it headless on port 5560 and waits for boot_completed
//   node scripts/emulator.mjs stop
//
// Needs the SDK packages "emulator", "platform-tools" and "system-images;android-34;google_apis;x86_64"
// (sdkmanager), and hardware acceleration (WHPX on Windows, KVM on Linux).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { sdkRoot } from '../utils/driver.mjs';

const AVD = 'mg-qa-34';
const PORT = 5560;
const SERIAL = `emulator-${PORT}`;
const IMAGE = 'system-images;android-34;google_apis;x86_64';
const sdk = sdkRoot();
if (!sdk || !fs.existsSync(sdk)) { console.error('Android SDK not found: set ANDROID_HOME'); process.exit(2); }
const win = process.platform === 'win32';
const tool = (...p) => path.join(sdk, ...p);
const adb = (...args) => spawnSync(tool('platform-tools', win ? 'adb.exe' : 'adb'), ['-s', SERIAL, ...args], { encoding: 'utf8' });

const cmd = process.argv[2];
if (cmd === 'create') {
  const avdmanager = tool('cmdline-tools', 'latest', 'bin', win ? 'avdmanager.bat' : 'avdmanager');
  // cmd.exe splits unquoted ";" in batch arguments, so the package name is quoted for it explicitly.
  const r = win
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `echo no| "${avdmanager}" create avd -n ${AVD} -k "${IMAGE}" -d pixel_6 --force`], { encoding: 'utf8', windowsVerbatimArguments: true })
    : spawnSync('sh', ['-c', `echo no | "${avdmanager}" create avd -n ${AVD} -k "${IMAGE}" -d pixel_6 --force`], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(1); }
  console.log(`created AVD ${AVD}`);
} else if (cmd === 'start') {
  if (adb('get-state').stdout?.trim() === 'device') { console.log(`${SERIAL} already running`); process.exit(0); }
  // Host GPU and 4 cores: with software rendering SystemUI stops responding under the QA load.
  const child = spawn(tool('emulator', win ? 'emulator.exe' : 'emulator'),
    ['-avd', AVD, '-port', String(PORT), '-no-window', '-no-audio', '-no-snapshot', '-no-boot-anim', '-gpu', 'host', '-cores', '4', '-memory', '4096'],
    { detached: true, stdio: 'ignore' });
  child.unref();
  const deadline = Date.now() + 6 * 60_000;
  while (Date.now() < deadline) {
    if (adb('shell', 'getprop', 'sys.boot_completed').stdout?.trim() === '1') break;
    await new Promise((r) => setTimeout(r, 3000));
  }
  if (adb('shell', 'getprop', 'sys.boot_completed').stdout?.trim() !== '1') { console.error(`${SERIAL} did not boot within 6 minutes`); process.exit(1); }
  // Deterministic, quiet device: no animations, no crash/ANR dialogs over the app under test.
  for (const s of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) adb('shell', 'settings', 'put', 'global', s, '0');
  adb('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1');
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  console.log(`${SERIAL} booted (set ANDROID_SERIAL=${SERIAL} if more than one device is connected)`);
} else if (cmd === 'stop') {
  console.log(adb('emu', 'kill').stdout?.trim() || 'not running');
} else {
  console.error('Usage: emulator.mjs <create|start|stop>');
  process.exit(2);
}
