#!/usr/bin/env node
// Entry point: starts the disposable QA environment sized for the profile, then runs run.mjs in it.
//
//   node perf.mjs --profile <smoke|baseline|stress|spike|endurance> [--slot N] [--results DIR]
//   node perf.mjs --plan-only --profile baseline      (print the resolved profile and user pool)
//
// One measured profile runs per environment at a time: qa-env holds a machine-wide lock locally,
// and the workflow uses a concurrency group. The performance database and ports (slot) are
// separate from the functional suites'.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveProfile, planUsers } from './lib/profiles.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? def : process.argv[i + 1]; };
const profileName = arg('profile', process.env.PERF_PROFILE || 'smoke');
const slot = arg('slot', process.env.PERF_SLOT || '5');
const results = path.resolve(arg('results', path.join(ROOT, 'qa-results', 'performance')));

const { profile, shape, problems } = resolveProfile(profileName, process.env.PERF_PROFILE_OVERRIDES);
const plan = planUsers(profile, shape);
console.log(`[perf] ${profileName}: ${profile.description}`);
console.log(`[perf] peak ${shape.peakVUs} VUs, ${shape.measureS} s measured after ${profile.warmup.duration} warm-up`);
console.log(`[perf] user pool: ${plan.math}`);
if (problems.length) console.log(`[perf] profile problems (reported as a failed case): ${problems.join('; ')}`);
if (process.argv.includes('--plan-only')) process.exit(problems.length ? 1 : 0);

const r = spawnSync(process.execPath, [
  path.join(ROOT, 'automation', 'env', 'qa-env.mjs'), 'run', '--suite', 'performance', '--slot', String(slot), '--results', results,
  '--perf-users', String(plan.users), '--', process.execPath, path.join(HERE, 'run.mjs'), '--profile', profileName,
], { stdio: 'inherit', env: process.env });
process.exit(r.status ?? 3);
