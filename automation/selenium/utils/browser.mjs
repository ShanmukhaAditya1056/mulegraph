// Browser lifecycle per spec and evidence capture after every attempt.
//
//   const b = useBrowser({ user: () => freshUser('cases') });  // one signed-in browser per describe
//   const b = useBrowser({ perTest: true });                    // a fresh browser per test (auth specs)
//
// After each attempt the root afterEach hook (scripts/run.mjs) saves a screenshot and the
// browser console log, then closes per-test browsers.
import fs from 'node:fs';
import path from 'node:path';
import { createDriver } from './driver.mjs';
import { cfg, resultsPath } from '../config/index.mjs';
import { addEvidence } from './registry.mjs';
import { signInUI } from '../pages/LoginPage.mjs';

let current = null;

export function useBrowser({ perTest = false, user = null } = {}) {
  const state = { driver: null, user: null };
  const start = async () => {
    state.driver = await createDriver();
    current = { driver: state.driver, perTest };
    if (user) {
      state.user = typeof user === 'function' ? await user() : user;
      await signInUI(state.driver, state.user);
    }
  };
  if (perTest) {
    globalThis.beforeEach(async function () { await start(); });
  } else {
    globalThis.before(async function () { await start(); });
    globalThis.beforeEach(function () { current = { driver: state.driver, perTest: false }; });
    globalThis.after(async function () {
      if (state.driver) await state.driver.quit().catch(() => {});
      state.driver = null;
      current = null;
    });
  }
  return state;
}

const redact = (s) => s
  .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [REDACTED]')
  .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*\.?[A-Za-z0-9_-]*/g, '[JWT REDACTED]')
  .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[KEY REDACTED]');

/** Saves a screenshot and the console log for the attempt that just ended. */
export async function captureEvidence(test) {
  const id = test?.qaId ?? test?.title?.split(' ')[0]; // retry clones keep the title, not custom fields
  if (!id || !current?.driver || test.state === 'pending') return;
  // Mocha sets no state on an attempt that is about to be retried; it did not pass.
  const state = test.state ?? 'failed';
  const attempt = test.currentRetry() + 1;
  const base = `${id}-attempt${attempt}`;
  const files = [];
  const driver = current.driver;
  try {
    fs.mkdirSync(resultsPath('screenshots'), { recursive: true });
    fs.writeFileSync(resultsPath('screenshots', `${base}.png`), await driver.takeScreenshot(), 'base64');
    files.push(`screenshots/${base}.png`);
  } catch { /* browser gone */ }
  try {
    fs.mkdirSync(resultsPath('browser-logs'), { recursive: true });
    const url = await driver.getCurrentUrl();
    const entries = await driver.manage().logs().get('browser');
    const lines = entries.map((e) => `${new Date(e.timestamp).toISOString()} ${e.level.name} ${e.message}`);
    fs.writeFileSync(resultsPath('browser-logs', `${base}.log`), redact([`# ${id} attempt ${attempt} (${state}) at ${url}`, ...lines].join('\n')) + '\n');
    files.push(`browser-logs/${base}.log`);
  } catch { /* browser gone */ }
  addEvidence(id, attempt, state, files);
}

/** Closes the browser of a per-test spec after its evidence has been captured. */
export async function releasePerTestBrowser() {
  if (current?.perTest) {
    await current.driver.quit().catch(() => {});
    current = null;
  }
}

export const evidenceDir = () => path.relative(process.cwd(), cfg.resultsDir);
