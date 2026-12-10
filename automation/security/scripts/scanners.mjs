#!/usr/bin/env node
// Defensive scanners, each in a pinned Docker image, reading the repository read-only:
//   Semgrep (source), Trivy (dependency vulnerabilities + IaC/config), Gitleaks (secrets in git
//   history), OWASP Dependency-Check (only when NVD_API_KEY is set).
// Writes <out>/raw/<tool>.json, <out>/findings.json (deduplicated, redacted) and
// <out>/scanner-status.json. A scanner that cannot run is recorded as not_run/error with the
// reason; it never counts as "no findings". Exit code: 0, or 3 when any required scanner errored.
//
//   node scripts/scanners.mjs --out <dir> [--only semgrep,trivy,gitleaks,dependency-check]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { ROOT } from '../lib/inventory.mjs';

export const IMAGES = {
  semgrep: 'semgrep/semgrep:1.188.0',
  trivy: 'aquasec/trivy:0.77.0',
  gitleaks: 'zricethezav/gitleaks:v8.30.1',
  'dependency-check': 'owasp/dependency-check:12.1.0',
};
const EXCLUDE = ['node_modules', 'venv', '.venv', 'dist', 'build', '.dart_tool', '.gradle', 'qa-results', 'test-results', 'ml/data', '.git'];

const { values: args } = parseArgs({ options: { out: { type: 'string' }, only: { type: 'string' } } });
if (!args.out) { console.error('Usage: scanners.mjs --out <dir> [--only a,b]'); process.exit(2); }
const OUT = path.resolve(args.out);
const RAW = path.join(OUT, 'raw');
fs.mkdirSync(RAW, { recursive: true });
const only = args.only ? new Set(args.only.split(',')) : null;

const docker = (argv, timeoutMs) => spawnSync('docker', argv, { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });

// Semgrep and Trivy read a snapshot of the files git tracks or would track (not ignored), so
// dependency folders, build output and local data are never walked. Gitleaks reads the real .git.
const SNAP = path.join(OUT, '.snapshot');
function snapshot() {
  fs.rmSync(SNAP, { recursive: true, force: true });
  const ls = spawnSync('git', ['-C', ROOT, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (ls.status !== 0) throw new Error(`git ls-files failed: ${tail(ls.stderr)}`);
  const files = ls.stdout.split('\0').filter((f) => f && !EXCLUDE.some((d) => f === d || f.startsWith(`${d}/`) || f.includes(`/${d}/`)) && fs.existsSync(path.join(ROOT, f)));
  for (const f of files) { fs.mkdirSync(path.join(SNAP, path.dirname(f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(SNAP, f)); }
  return files.length;
}
const mountsOf = (src) => ['--mount', `type=bind,source=${src},target=/src,readonly`, '--mount', `type=bind,source=${RAW},target=/out`];
let mounts = mountsOf(ROOT);
const tail = (s, n = 800) => String(s ?? '').trim().slice(-n);

function run(tool, argv, { timeoutMs = 20 * 60_000, okCodes = [0] } = {}) {
  const started = Date.now();
  const name = `mg-scan-${tool}-${process.pid}`;
  const r = docker(['run', '--rm', '--name', name, ...argv], timeoutMs);
  if (r.error) docker(['rm', '-f', name], 60_000); // a killed docker CLI leaves its container running
  const status = r.error ? 'error' : okCodes.includes(r.status) ? 'ran' : 'error';
  return { tool, image: IMAGES[tool], status, exitCode: r.status, durationMs: Date.now() - started, error: r.error ? r.error.message : status === 'error' ? tail(r.stderr || r.stdout) : null };
}

const scanners = {
  semgrep: () => {
    const v = docker(['run', '--rm', IMAGES.semgrep, 'semgrep', '--version'], 120_000);
    const res = run('semgrep', [...mounts, '-w', '/src', IMAGES.semgrep, 'semgrep', 'scan', '--config', 'p/default', '--metrics', 'off', '--json',
      '--output', '/out/semgrep.json', ...EXCLUDE.flatMap((d) => ['--exclude', d]), '/src'], { okCodes: [0, 1] });
    return { ...res, version: v.stdout?.trim() || null, ruleset: 'p/default' };
  },
  trivy: () => {
    const cache = path.join(ROOT, 'qa-results', '.trivy-cache');
    fs.mkdirSync(cache, { recursive: true });
    const cacheMount = ['--mount', `type=bind,source=${cache},target=/root/.cache/trivy`];
    const v = docker(['run', '--rm', IMAGES.trivy, '--version'], 120_000);
    const res = run('trivy', [...mounts, ...cacheMount, IMAGES.trivy, 'fs', '--scanners', 'vuln,misconfig', '--format', 'json', '--output', '/out/trivy.json',
      '--skip-dirs', EXCLUDE.map((d) => `**/${d}`).join(','), '/src']);
    return { ...res, version: (v.stdout?.match(/Version: (\S+)/) ?? [])[1] ?? null };
  },
  gitleaks: () => {
    if (!fs.existsSync(path.join(ROOT, '.git'))) return { tool: 'gitleaks', image: IMAGES.gitleaks, status: 'not_run', error: 'no .git directory (checkout without history)' };
    const v = docker(['run', '--rm', IMAGES.gitleaks, 'version'], 120_000);
    // git mode scans committed history only; untracked local files (.env, keystores) are not part of the repository.
    const res = run('gitleaks', ['-e', 'GIT_CONFIG_COUNT=1', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', 'GIT_CONFIG_VALUE_0=*', ...mountsOf(ROOT), IMAGES.gitleaks,
      'git', '/src', '--redact', '--no-banner', '--exit-code', '0', '--report-format', 'json', '--report-path', '/out/gitleaks.json']);
    return { ...res, version: v.stdout?.trim() || null, mode: 'git history (committed files only)' };
  },
  'dependency-check': () => {
    if (!process.env.NVD_API_KEY) return { tool: 'dependency-check', image: IMAGES['dependency-check'], status: 'not_run', error: 'NVD_API_KEY not set (the NVD download is impractical without a key); Trivy covers dependency CVEs' };
    const data = path.join(ROOT, 'qa-results', '.dc-data');
    fs.mkdirSync(data, { recursive: true });
    const res = run('dependency-check', [...mountsOf(ROOT), '--mount', `type=bind,source=${data},target=/usr/share/dependency-check/data`, '-e', 'NVD_API_KEY',
      IMAGES['dependency-check'], '--scan', '/src/api', '--scan', '/src/web', '--scan', '/src/automation', '--exclude', '**/node_modules/**',
      '--format', 'JSON', '--out', '/out/dependency-check.json', '--nvdApiKey', process.env.NVD_API_KEY, '--disableAssembly'], { timeoutMs: 60 * 60_000 });
    return { ...res, version: '12.1.0' };
  },
};

// ---------- normalisation ----------
const SEV = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low', UNKNOWN: 'Low', ERROR: 'High', WARNING: 'Medium', INFO: 'Low' };
const readRaw = (f) => { const p = path.join(RAW, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const rel = (p) => String(p ?? '').replace(/^\/src\//, '');
const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);

function normalise() {
  const out = [];
  const sg = readRaw('semgrep.json');
  for (const r of sg?.results ?? []) {
    const m = r.extra?.metadata ?? {};
    out.push({
      tool: 'semgrep', rule: r.check_id, title: (r.extra?.message ?? '').split('\n')[0].slice(0, 300), severity: SEV[r.extra?.severity] ?? 'Low',
      confidence: (m.confidence ?? 'medium').toLowerCase(), location: `${rel(r.path)}:${r.start?.line}`, file: rel(r.path), line: r.start?.line ?? null,
      cwe: asList(m.cwe).map((c) => String(c).split(':')[0]).join(', ') || null, owasp: asList(m.owasp).join(', ') || null,
      impact: m.impact ?? null, remediation: m.references ? `See ${asList(m.references)[0]}` : 'Review the flagged code against the rule description.', package: null,
    });
  }
  const tv = readRaw('trivy.json');
  for (const res of tv?.Results ?? []) {
    for (const v of res.Vulnerabilities ?? []) {
      out.push({
        tool: 'trivy', rule: v.VulnerabilityID, title: `${v.PkgName} ${v.InstalledVersion}: ${v.Title ?? v.VulnerabilityID}`.slice(0, 300), severity: SEV[v.Severity] ?? 'Low',
        confidence: 'high', location: res.Target, file: res.Target, line: null, cwe: asList(v.CweIDs).join(', ') || null, owasp: 'A06:2021 Vulnerable and Outdated Components',
        impact: (v.Description ?? '').slice(0, 300) || null, remediation: v.FixedVersion ? `Upgrade ${v.PkgName} to ${v.FixedVersion}` : 'No fixed version yet; track upstream or replace the package.',
        package: `${v.PkgName}@${v.InstalledVersion}`,
      });
    }
    for (const c of res.Misconfigurations ?? []) {
      if (c.Status && c.Status !== 'FAIL') continue;
      out.push({
        tool: 'trivy', rule: c.ID, title: c.Title?.slice(0, 300) ?? c.ID, severity: SEV[c.Severity] ?? 'Low', confidence: 'high',
        location: `${res.Target}:${c.CauseMetadata?.StartLine ?? ''}`, file: res.Target, line: c.CauseMetadata?.StartLine ?? null, cwe: null,
        owasp: 'A05:2021 Security Misconfiguration', impact: c.Description?.slice(0, 300) ?? null, remediation: c.Resolution ?? null, package: null,
      });
    }
  }
  const gl = readRaw('gitleaks.json');
  for (const g of gl ?? []) {
    const keyLike = /private-key|service-account|gcp|aws-secret/i.test(g.RuleID);
    out.push({
      tool: 'gitleaks', rule: g.RuleID, title: `${g.Description} (commit ${String(g.Commit ?? '').slice(0, 8)})`, severity: keyLike ? 'Critical' : 'High',
      confidence: 'medium', location: `${g.File}:${g.StartLine}`, file: g.File, line: g.StartLine, cwe: 'CWE-798', owasp: 'A07:2021 Identification and Authentication Failures',
      impact: 'A credential committed to git history stays readable to anyone with repository access, even after deletion.',
      remediation: 'Revoke and rotate the credential, then remove it from history (git filter-repo) if the repository is shared.', package: null,
      // Secret and Match are deliberately not copied; gitleaks also ran with --redact.
    });
  }
  const dc = readRaw('dependency-check.json');
  for (const dep of dc?.dependencies ?? []) {
    for (const v of dep.vulnerabilities ?? []) {
      out.push({
        tool: 'dependency-check', rule: v.name, title: `${dep.fileName}: ${v.name}`, severity: SEV[String(v.severity).toUpperCase()] ?? 'Low', confidence: 'medium',
        location: rel(dep.filePath), file: rel(dep.filePath), line: null, cwe: asList(v.cwes).join(', ') || null, owasp: 'A06:2021 Vulnerable and Outdated Components',
        impact: (v.description ?? '').slice(0, 300), remediation: 'Upgrade to a version without this CVE.', package: dep.fileName,
      });
    }
  }
  // Deduplicate: the same CVE in the same package reported for several lockfiles, or by two tools,
  // becomes one finding listing every location.
  const byKey = new Map();
  for (const f of out) {
    const key = f.package ? `${f.rule}|${f.package}` : `${f.rule}|${f.location}`;
    const prev = byKey.get(key);
    if (prev) { prev.locations = [...new Set([...prev.locations, f.location])]; prev.tools = [...new Set([...prev.tools, f.tool])]; }
    else byKey.set(key, { ...f, tools: [f.tool], locations: [f.location] });
  }
  const order = { Critical: 0, High: 1, Medium: 2, Low: 3 };
  return [...byKey.values()].sort((a, b) => order[a.severity] - order[b.severity] || a.rule.localeCompare(b.rule))
    .map((f, i) => ({ id: `FND-${String(i + 1).padStart(3, '0')}`, ...f }));
}

// ---------- main ----------
const status = [];
const needsSnapshot = ['semgrep', 'trivy'].some((t) => !only || only.has(t));
let snapshotError = null;
if (needsSnapshot) {
  try { console.log(`[scanners] snapshot: ${snapshot()} files`); mounts = mountsOf(SNAP); } catch (e) { snapshotError = e.message; }
}
for (const [tool, fn] of Object.entries(scanners)) {
  if (only && !only.has(tool)) continue;
  console.log(`[scanners] ${tool} (${IMAGES[tool]}) ...`);
  let s;
  try {
    if (snapshotError && (tool === 'semgrep' || tool === 'trivy')) throw new Error(`no source snapshot: ${snapshotError}`);
    s = fn();
  } catch (e) { s = { tool, image: IMAGES[tool], status: 'error', error: e.message }; }
  console.log(`[scanners] ${tool}: ${s.status}${s.error ? ` - ${s.error.split('\n')[0]}` : ''}`);
  status.push(s);
}
fs.rmSync(SNAP, { recursive: true, force: true });
let findings = [];
try { findings = normalise(); } catch (e) { status.push({ tool: 'normalise', status: 'error', error: e.message }); }
fs.writeFileSync(path.join(OUT, 'scanner-status.json'), JSON.stringify({ generatedAt: new Date().toISOString(), scanners: status }, null, 2) + '\n');
fs.writeFileSync(path.join(OUT, 'findings.json'), JSON.stringify(findings, null, 2) + '\n');
const bySev = findings.reduce((m, f) => ({ ...m, [f.severity]: (m[f.severity] ?? 0) + 1 }), {});
console.log(`[scanners] ${findings.length} deduplicated findings ${JSON.stringify(bySev)} -> ${path.relative(ROOT, OUT)}`);
process.exit(status.some((s) => s.status === 'error') ? 3 : 0);
