// Appium session per spec file and evidence capture after every attempt.
//
//   const s = useApp({ user: () => freshUser('dash') });  // one session, signed in once, per describe
//   const s = useApp();                                    // signed out (auth specs reset the app per test)
//
// After each attempt the root afterEach hook (scripts/run.mjs) saves a screenshot, the UI
// hierarchy and the app's log lines for the attempt that just ended.
import fs from 'node:fs';
import { newSession, adb } from './driver.mjs';
import { resultsPath } from '../config/index.mjs';
import { addEvidence } from './registry.mjs';
import { App } from '../pages/App.mjs';

let current = null;

export function useApp({ user = null } = {}) {
  const state = { driver: null, app: null, user: null };
  globalThis.before(async function () {
    // Setup is tried twice, each with a new session: a busy emulator occasionally drops one
    // session or screen read. A second failure is reported as before.
    this.timeout(2 * this.timeout());
    if (user) state.user = typeof user === 'function' ? await user() : user;
    for (let attempt = 1; ; attempt++) {
      try {
        state.driver = await newSession();
        state.app = new App(state.driver);
        current = state;
        if (state.user) await state.app.signIn(state.user);
        return;
      } catch (error) {
        if (attempt === 2) throw error;
        console.warn(`[appium] setup attempt 1 failed, retrying with a new session: ${String(error.message).split('\n')[0]}`);
        await state.driver?.deleteSession().catch(() => {});
        state.driver = null;
      }
    }
  });
  globalThis.beforeEach(function () { current = state; });
  globalThis.after(async function () {
    if (state.driver) await state.driver.deleteSession().catch(() => {});
    state.driver = null;
    current = null;
  });
  return state;
}

const redact = (s) => s
  .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [REDACTED]')
  .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*\.?[A-Za-z0-9_-]*/g, '[JWT REDACTED]')
  .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[KEY REDACTED]')
  .replace(/(oobCode=)[A-Za-z0-9_-]+/g, '$1[REDACTED]');

/** Clears the device log so each attempt's evidence holds only its own lines. */
export function clearDeviceLog() {
  try { adb(['logcat', '-c']); } catch { /* evidence is best-effort */ }
}

/** Saves a screenshot, the UI hierarchy and the app's log for the attempt that just ended. */
export async function captureEvidence(test) {
  const id = test?.qaId ?? test?.title?.split(' ')[0]; // retry clones keep the title, not custom fields
  const driver = current?.driver;
  if (!id || !driver || test.state === 'pending') return;
  const state = test.state ?? 'failed'; // Mocha sets no state on an attempt that is about to be retried
  const attempt = test.currentRetry() + 1;
  const base = `${id}-attempt${attempt}`;
  const files = [];
  const save = (dir, name, data, enc) => { fs.mkdirSync(resultsPath(dir), { recursive: true }); fs.writeFileSync(resultsPath(dir, name), data, enc); files.push(`${dir}/${name}`); };
  try { save('screenshots', `${base}.png`, await driver.takeScreenshot(), 'base64'); } catch { /* session gone */ }
  if (state !== 'passed') {
    try { save('ui-dumps', `${base}.xml`, await driver.getPageSource()); } catch { /* session gone */ }
  }
  try {
    const log = adb(['logcat', '-d', '-v', 'time', '-s', 'flutter:V', 'AndroidRuntime:E', 'System.err:W'], { timeout: 20_000 });
    save('device-logs', `${base}.log`, redact(`# ${id} attempt ${attempt} (${state})\n${log}\n`));
  } catch { /* adb gone */ }
  clearDeviceLog();
  addEvidence(id, attempt, state, files);
}
