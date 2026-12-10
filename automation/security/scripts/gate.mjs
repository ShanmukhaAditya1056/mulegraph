#!/usr/bin/env node
// Findings gate: exits 1 when the review has findings at the given severities (default Critical).
//   node scripts/gate.mjs --review <dir with review.json> [--fail-on Critical,High]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({ options: { review: { type: 'string' }, 'fail-on': { type: 'string', default: 'Critical' } } });
if (!args.review) { console.error('Usage: gate.mjs --review <dir> [--fail-on Critical,High]'); process.exit(2); }
const file = path.join(path.resolve(args.review), 'review.json');
if (!fs.existsSync(file)) { console.error(`[gate] ${file} missing: the report step did not run`); process.exit(3); }
const { findings } = JSON.parse(fs.readFileSync(file, 'utf8'));
const levels = args['fail-on'].split(',').map((s) => s.trim());
const hits = levels.map((l) => [l, findings[l] ?? 0]).filter(([, n]) => n > 0);
const summary = `Findings gate (fail on ${levels.join(', ')}): ${hits.length ? `FAILED (${hits.map(([l, n]) => `${n} ${l}`).join(', ')})` : 'passed'}; totals Critical ${findings.Critical}, High ${findings.High}, Medium ${findings.Medium}, Low ${findings.Low}`;
console.log(`[gate] ${summary}`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n**${summary}**\n`);
process.exit(hits.length ? 1 : 0);
