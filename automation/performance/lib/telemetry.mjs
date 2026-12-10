// Resource telemetry during the k6 run: CPU and memory of the API process (found by its
// listening port) and of the QA containers (Neo4j, Postgres in CI, the k6 container locally).
// Best effort: anything that cannot be sampled is reported as "not collected", never guessed.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const WIN = process.platform === 'win32';

export function findPidByPort(port) {
  if (WIN) {
    const r = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
    for (const line of (r.stdout || '').split(/\r?\n/)) {
      const f = line.trim().split(/\s+/);
      if (f[0] === 'TCP' && f[3] === 'LISTENING' && f[1].endsWith(`:${port}`)) return Number(f[4]);
    }
    return null;
  }
  const r = spawnSync('ss', ['-ltnpH', `sport = :${port}`], { encoding: 'utf8' });
  const m = (r.stdout || '').match(/pid=(\d+)/);
  return m ? Number(m[1]) : null;
}

/** Containers to watch: this run's QA containers locally; postgres/neo4j service containers in CI. */
export function qaContainers(extraNames = []) {
  const r = spawnSync('docker', ['ps', '--format', '{{.Names}}\t{{.Image}}'], { encoding: 'utf8' });
  if (r.status !== 0) return [];
  const ci = process.env.GITHUB_ACTIONS === 'true';
  return (r.stdout || '').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'))
    .filter(([name, image]) => name.startsWith('mg-qa-') || extraNames.includes(name) || (ci && /^(postgres|neo4j)/.test(image)))
    .map(([name, image]) => ({ name, image }));
}

const mib = (s) => {
  const m = String(s).trim().match(/^([\d.]+)\s*([KMGT]?i?B)$/i);
  if (!m) return null;
  const f = { B: 1 / 1048576, KB: 1 / 1024, KIB: 1 / 1024, MB: 1, MIB: 1, GB: 1024, GIB: 1024, TB: 1048576, TIB: 1048576 }[m[2].toUpperCase()];
  return f === undefined ? null : Number(m[1]) * f;
};

export class Telemetry {
  constructor({ apiPid, logFile }) {
    this.apiPid = apiPid;
    this.logFile = logFile;
    this.samples = []; // { t, source, cpuPct, memMiB }
    this.notes = [];
    this.procs = [];
  }

  start(containerNames) {
    if (this.apiPid) this.#startProcessSampler(); else this.notes.push('API process not found by port; API CPU/RSS not collected');
    if (containerNames.length) this.#startDockerStats(containerNames); else this.notes.push('no QA containers found; container stats not collected');
  }

  #startProcessSampler() {
    const pid = this.apiPid;
    if (WIN) {
      // One long-lived PowerShell loop (cheaper than a process per sample).
      const ps = `$ErrorActionPreference='Stop'; while ($true) { $p = Get-Process -Id ${pid}; `
        + `'{0},{1},{2}' -f [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(), $p.TotalProcessorTime.TotalMilliseconds, $p.WorkingSet64; Start-Sleep -Milliseconds 1000 }`;
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
      this.procs.push(child);
      let prev = null, buf = '';
      child.stdout.on('data', (d) => {
        buf += d;
        const lines = buf.split(/\r?\n/); buf = lines.pop();
        for (const l of lines) {
          const [t, cpuMs, ws] = l.split(',').map(Number);
          if (!Number.isFinite(t)) continue;
          if (prev) this.samples.push({ t, source: 'api-process', cpuPct: ((cpuMs - prev.cpuMs) / (t - prev.t)) * 100, memMiB: ws / 1048576 });
          prev = { t, cpuMs };
        }
      });
      return;
    }
    const tick = Number(spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }).stdout) || 100;
    let prev = null;
    this.timer = setInterval(() => {
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
        const cpuMs = ((Number(stat[11]) + Number(stat[12])) / tick) * 1000; // utime + stime
        const rss = Number(fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1]) / 1024;
        const t = Date.now();
        if (prev) this.samples.push({ t, source: 'api-process', cpuPct: ((cpuMs - prev.cpuMs) / (t - prev.t)) * 100, memMiB: rss });
        prev = { t, cpuMs };
      } catch { /* process gone */ }
    }, 1000);
  }

  #startDockerStats(names) {
    const child = spawn('docker', ['stats', '--format', '{{json .}}', ...names], { windowsHide: true });
    this.procs.push(child);
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const raw of lines) {
        const l = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim(); // docker stats redraws with ANSI codes
        const i = l.indexOf('{');
        if (i === -1) continue;
        try {
          const s = JSON.parse(l.slice(i));
          if (!s.Name || s.CPUPerc === '--') continue;
          this.samples.push({ t: Date.now(), source: `container:${s.Name}`, cpuPct: parseFloat(s.CPUPerc), memMiB: mib(String(s.MemUsage).split('/')[0]) });
        } catch { /* partial line */ }
      }
    });
  }

  /** k6's own container starts after the sampler; watch it once it exists. */
  addContainer(name) {
    this.pending = setTimeout(() => this.#startDockerStats([name]), 3000);
  }

  stop() {
    clearInterval(this.timer);
    clearTimeout(this.pending);
    for (const p of this.procs) { try { if (WIN) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); else p.kill(); } catch { /* gone */ } }
    if (this.logFile) fs.writeFileSync(this.logFile, ['t,source,cpuPct,memMiB', ...this.samples.map((s) => `${new Date(s.t).toISOString()},${s.source},${s.cpuPct?.toFixed(2)},${s.memMiB?.toFixed(1)}`)].join('\n') + '\n');
  }

  /** avg/max CPU% and max memory per source, within [from, to] (ms epoch). */
  summarize(from, to) {
    const by = {};
    for (const s of this.samples) {
      if (s.t < from || s.t > to || !Number.isFinite(s.cpuPct)) continue;
      (by[s.source] ??= []).push(s);
    }
    return Object.entries(by).map(([source, xs]) => ({
      source, samples: xs.length,
      cpuAvgPct: xs.reduce((a, b) => a + b.cpuPct, 0) / xs.length,
      cpuMaxPct: Math.max(...xs.map((x) => x.cpuPct)),
      memMaxMiB: Math.max(...xs.map((x) => x.memMiB ?? 0)),
    }));
  }
}
