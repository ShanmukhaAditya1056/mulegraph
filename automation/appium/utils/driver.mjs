// Appium server and session lifecycle. The server runs from this package (pinned appium and
// uiautomator2 driver in APPIUM_HOME=automation/appium/.appium); one session per spec file.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { remote } from 'webdriverio';
import { cfg, APP_ID, SUITE_DIR, resultsPath } from '../config/index.mjs';

export const APPIUM_HOME = path.join(SUITE_DIR, '.appium');
/** Android SDK root: ANDROID_HOME / ANDROID_SDK_ROOT, else the Android Studio default on Windows. */
export const sdkRoot = () => process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk')) || null;
const adbPath = () => {
  const sdk = sdkRoot();
  const exe = sdk && path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
  return exe && fs.existsSync(exe) ? exe : 'adb';
};

/** Runs adb against the chosen device; returns trimmed stdout or throws. */
export function adb(args, { timeout = 120_000 } = {}) {
  const serial = cfg.device ? ['-s', cfg.device] : [];
  const r = spawnSync(adbPath(), [...serial, ...args], { encoding: 'utf8', timeout });
  if (r.status !== 0) throw new Error(`adb ${args.join(' ')} failed: ${(r.stderr || r.stdout || r.error?.message || '').trim().slice(0, 300)}`);
  return (r.stdout ?? '').trim();
}

/** The connected, booted device serial (exactly one unless ANDROID_SERIAL picks one). */
export function deviceSerial() {
  const list = spawnSync(adbPath(), ['devices'], { encoding: 'utf8' }).stdout ?? '';
  const devices = list.split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter(([s, st]) => s && st === 'device').map(([s]) => s);
  if (cfg.device) { if (!devices.includes(cfg.device)) throw new Error(`device ${cfg.device} is not connected`); return cfg.device; }
  if (devices.length !== 1) throw new Error(`expected one Android device, found ${devices.length} (${devices.join(', ') || 'none'}); set ANDROID_SERIAL`);
  cfg.device = devices[0];
  if (adb(['shell', 'getprop', 'sys.boot_completed']) !== '1') throw new Error(`${cfg.device} has not finished booting`);
  return cfg.device;
}

export async function startAppium() {
  // Local development only: APPIUM_REUSE=1 uses a server already listening on the port.
  if (process.env.APPIUM_REUSE === '1' && !cfg.ci) {
    try { if ((await fetch(`http://127.0.0.1:${cfg.appiumPort}/status`)).ok) return () => {}; } catch { /* start one */ }
  }
  const log = fs.openSync(resultsPath('appium-server.log'), 'w');
  const bin = path.join(SUITE_DIR, 'node_modules', 'appium', 'index.js');
  const child = spawn(process.execPath, [bin, '--address', '127.0.0.1', '--port', String(cfg.appiumPort), '--log-level', 'warn', '--log-no-colors', '--log-timestamp'], {
    env: { ...process.env, APPIUM_HOME, ANDROID_HOME: sdkRoot() ?? '' }, stdio: ['ignore', log, log],
  });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`appium exited with code ${child.exitCode}; see appium-server.log`);
    try { if ((await fetch(`http://127.0.0.1:${cfg.appiumPort}/status`)).ok) return () => child.kill(); } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error('appium did not start within 60 s');
}

/** The launcher activity of the installed app (it is not under the package name). */
export function launchActivity() {
  const line = adb(['shell', 'cmd', 'package', 'resolve-activity', '--brief', APP_ID]).split('\n').pop().trim();
  if (!line.startsWith(`${APP_ID}/`)) throw new Error(`no launcher activity for ${APP_ID}: ${line}`);
  return line.slice(APP_ID.length + 1);
}

export async function newSession() {
  return remote({
    hostname: '127.0.0.1', port: cfg.appiumPort, path: '/', logLevel: 'warn', connectionRetryCount: 1,
    capabilities: {
      platformName: 'Android',
      'appium:automationName': 'UiAutomator2',
      'appium:udid': cfg.device,
      'appium:appPackage': APP_ID,
      'appium:appActivity': launchActivity(),
      'appium:noReset': true, // app data is cleared explicitly by resetApp()
      'appium:autoGrantPermissions': true,
      'appium:newCommandTimeout': 300,
      'appium:disableWindowAnimation': true,
      'appium:uiautomator2ServerInstallTimeout': 120_000,
      'appium:uiautomator2ServerLaunchTimeout': 90_000,
      'appium:adbExecTimeout': 120_000,
      // Flutter screens with running animations never look idle to UiAutomator; do not wait for idle.
      'appium:settings[waitForIdleTimeout]': 0,
      // Flutter sends few accessibility events, so UiAutomator would wait the full acknowledgement
      // timeout (3 s) after every tap and scroll; the tests wait for the result they expect instead.
      'appium:settings[actionAcknowledgmentTimeout]': 100,
      'appium:settings[scrollAcknowledgmentTimeout]': 100,
    },
  });
}

/** Clears the QA app's data and starts its launcher explicitly after the reset. */
export function resetApp() {
  const activity = launchActivity();
  adb(['shell', 'am', 'force-stop', APP_ID]);
  const clear = adb(['shell', 'pm', 'clear', APP_ID]);
  if (clear !== 'Success') throw new Error(`Android could not clear the QA app: ${clear}`);
  // Clearing revokes permissions, and the system's notification prompt would cover the app after sign-in.
  adb(['shell', 'pm', 'grant', APP_ID, 'android.permission.POST_NOTIFICATIONS']);
  // No -W: on a busy emulator waiting for the launch to finish can outlast the adb timeout. The caller
  // polls for the first screen instead (App.fresh).
  const start = adb(['shell', 'am', 'start', '-n', `${APP_ID}/${activity}`], { timeout: 30_000 });
  if (/^Error/m.test(start)) throw new Error(`Android did not start the QA launcher activity: ${start.slice(0, 300)}`);
}

export function appVersion() {
  try {
    const dump = adb(['shell', 'dumpsys', 'package', APP_ID]);
    return dump.match(/versionName=(\S+)/)?.[1] ?? null;
  } catch { return null; }
}
