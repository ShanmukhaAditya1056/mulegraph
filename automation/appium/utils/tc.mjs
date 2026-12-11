// tc(): declares one Android test case with the metadata the result contract needs and
// registers it as a Mocha test titled "<id> <title> @tag ...", so --grep @smoke selects smoke cases.
import fs from 'node:fs';
import { cfg } from '../config/index.mjs';
import { meta, actuals, blocked, quarantined } from './registry.mjs';

// Known issues skipped in CI, each with its reason; listed as skipped in the report.
const QUARANTINE = JSON.parse(fs.readFileSync(new URL('../config/quarantine.json', import.meta.url), 'utf8'));

const ID = /^AND-[A-Z0-9]+(-[A-Z0-9]+)*-[0-9]{3}$/;
const TAGS = new Set(['smoke', 'regression', 'critical', 'security', 'a11y', 'perf', 'offline', 'static-ui', 'known-defect']);

/**
 * @param {object} m  id, feature, module, title, priority, tags, roles, preconditions, steps, fixtureRef,
 *                    expected, requires (services), blocked (automation blocker), defect ({ where, summary })
 * @param {(ctx: {actual: string}) => Promise<void>} fn
 */
export function tc(m, fn) {
  if (!ID.test(m.id)) throw new Error(`bad test id ${m.id}`);
  if (meta.has(m.id)) throw new Error(`duplicate test id ${m.id}`);
  for (const t of m.tags) if (!TAGS.has(t)) throw new Error(`${m.id}: unknown tag ${t}`);
  for (const k of ['feature', 'module', 'title', 'priority', 'roles', 'expected', 'steps']) {
    if (!m[k]) throw new Error(`${m.id}: missing ${k}`);
  }
  if (meta.has(m.id) || declared.has(m.id)) throw new Error(`duplicate test id ${m.id}`);
  declared.add(m.id);
  const title = `${m.id} ${m.title} ${m.tags.map((t) => `@${t}`).join(' ')}`;
  if (QUARANTINE[m.id]) quarantined.set(m.id, QUARANTINE[m.id]);
  const test = QUARANTINE[m.id] ? globalThis.it.skip(title, () => {}) : globalThis.it(title, async function () {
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
  // Sharding (--shard i/n): whole describe blocks go to one shard, chosen by a hash of their title,
  // so a block's setup (sign-in, opening an account) runs once. Other shards' cases are not declared here.
  if (cfg.shard && shardOf(test.parent.fullTitle(), cfg.shard.total) !== cfg.shard.index) {
    test.parent.tests.splice(test.parent.tests.indexOf(test), 1);
    return test;
  }
  meta.set(m.id, m);
  test.qaId = m.id;
  m.suiteTitle = test.parent.fullTitle();
  m.file = (test.file ?? '').split(/[\\/]/).pop();
  if (m.tags.includes('known-defect')) test.retries(0); // a known defect fails for a fixed reason
  return test;
}

const declared = new Set(); // every id seen, in any shard, so duplicates are caught in every shard

/** FNV-1a hash of a describe title -> shard number 1..total. */
export function shardOf(key, total) {
  let h = 0x811c9dc5;
  for (const ch of key) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h % total) + 1;
}
