// Suite configuration, read from the variables qa-env.mjs exports (QA_*) plus the device and APK.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { qaUsers } from '../../env/lib/auth.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SUITE_DIR = path.resolve(HERE, '..');
export const ROOT = path.resolve(SUITE_DIR, '..', '..');
const env = process.env;

export const APP_ID = 'com.mulegraph.app';
export const cfg = {
  ci: env.GITHUB_ACTIONS === 'true',
  apiUrl: env.QA_API_URL || 'http://127.0.0.1:5140',
  slot: parseInt(env.QA_SLOT || '4', 10),
  apk: path.resolve(env.QA_APK || path.join(ROOT, 'mobile', 'build', 'app', 'outputs', 'flutter-apk', 'app-debug.apk')),
  device: env.ANDROID_SERIAL || null, // adb serial; null = the only connected device
  appiumPort: parseInt(env.APPIUM_PORT || '4723', 10),
  resultsDir: path.resolve(env.QA_RESULTS_DIR || path.join(ROOT, 'qa-results', 'appium')),
  services: env.QA_SERVICES ? JSON.parse(env.QA_SERVICES) : {},
  users: qaUsers(),
  timeouts: { test: 180_000, wait: 20_000, short: 5_000, launch: 90_000 },
  retries: 1,
  shard: parseShard(env.QA_SHARD), // "i/n", set by scripts/run.mjs --shard
};

function parseShard(v) {
  if (!v) return null;
  const m = /^(\d+)\/(\d+)$/.exec(v);
  if (!m || +m[1] < 1 || +m[1] > +m[2]) throw new Error(`bad shard "${v}": use i/n, e.g. 1/3`);
  return { index: +m[1], total: +m[2] };
}

export const resultsPath = (...p) => path.join(cfg.resultsDir, ...p);
