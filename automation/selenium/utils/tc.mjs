// tc(): declares one test case with the metadata the result contract needs, and registers
// it as a Mocha test titled "<id> <title> @tag ...", so --grep @smoke selects smoke cases.
import { cfg } from '../config/index.mjs';
import { meta, actuals, blocked } from './registry.mjs';

const ID = /^WEB-[A-Z0-9]+(-[A-Z0-9]+)*-[0-9]{3}$/;
const TAGS = new Set(['smoke', 'regression', 'critical', 'security', 'a11y', 'perf', 'offline', 'static-ui', 'known-defect']);

/**
 * @param {object} m  id, feature, module, title, priority, tags, roles, preconditions, steps,
 *                    fixtureRef, expected, requires (services), blocked (automation blocker),
 *                    defect ({ where, summary } for a known product defect)
 * @param {(ctx: {actual: string}) => Promise<void>} fn  test body; `this` is the Mocha context
 */
export function tc(m, fn) {
  if (!ID.test(m.id)) throw new Error(`bad test id ${m.id}`);
  if (meta.has(m.id)) throw new Error(`duplicate test id ${m.id}`);
  for (const t of m.tags) if (!TAGS.has(t)) throw new Error(`${m.id}: unknown tag ${t}`);
  for (const k of ['feature', 'module', 'title', 'priority', 'roles', 'expected', 'steps']) {
    if (!m[k]) throw new Error(`${m.id}: missing ${k}`);
  }
  meta.set(m.id, m);
  const title = `${m.id} ${m.title} ${m.tags.map((t) => `@${t}`).join(' ')}`;
  const test = globalThis.it(title, async function () {
    const missing = (m.requires ?? []).filter((s) => !cfg.services[s]);
    if (m.blocked || missing.length) {
      blocked.set(m.id, m.blocked ?? `Needs ${missing.join(', ')}, which is not running in this QA environment (QA_SERVICES)`);
      this.skip();
    }
    const ctx = {
      set actual(v) { actuals.set(m.id, String(v)); },
      get actual() { return actuals.get(m.id); },
    };
    await fn.call(this, ctx);
  });
  test.qaId = m.id;
  m.suiteTitle = test.parent.fullTitle();
  m.file = (test.file ?? '').split(/[\\/]/).pop();
  // A known product defect fails for a fixed reason; retrying it only wastes time.
  if (m.tags.includes('known-defect')) test.retries(0);
  return test;
}
