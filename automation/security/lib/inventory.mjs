// Endpoint inventory generated from the API source (api/src/app.ts + api/src/routes/*.ts).
// Nothing here is hand-typed: methods, paths, middleware and line numbers are parsed from
// the code, so the inventory drifts with the code instead of going stale.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** Middleware names that change who may call a route. */
const AUTH_MW = new Set(['identifyInvestigator', 'requireInvestigator', 'verifyToken']);

function parseHandlers(argText) {
  // Identifiers passed before the inline handler, e.g. requireInvestigator, logActivity('x', ...).
  const names = [];
  for (const part of argText.split(/,(?![^(]*\))/)) {
    const t = part.trim();
    if (t.startsWith('async') || t.startsWith('(') || t.startsWith('function')) break;
    const m = /^([A-Za-z_]\w*)/.exec(t);
    if (m) names.push(m[1]);
  }
  return names;
}

/** Parses the API and returns { endpoints, globalMiddleware, appFile }. */
export function buildInventory() {
  const appFile = path.join(ROOT, 'api', 'src', 'app.ts');
  const app = fs.readFileSync(appFile, 'utf8');

  // import fooRoutes from './routes/foo'
  const imports = {};
  for (const m of app.matchAll(/import\s+(\w+)\s+from\s+'\.\/routes\/(\w+)'/g)) imports[m[1]] = path.join(ROOT, 'api', 'src', 'routes', `${m[2]}.ts`);

  // Global auth gate: app.use('/api/', identifyInvestigator, requireInvestigator)
  const gate = /app\.use\('\/api\/',\s*identifyInvestigator,\s*requireInvestigator\)/.exec(app);
  const gateLine = gate ? lineOf(app, gate.index) : null;
  const limiter = /app\.use\('\/api\/',\s*rateLimit\(/.exec(app);
  const limiterLine = limiter ? lineOf(app, limiter.index) : null;
  // Role gate: app.use('/api/', requireRole(ROLES)); routes before it also answer people without a role.
  const roleGate = /app\.use\('\/api\/',\s*requireRole\(ROLES\)\)/.exec(app);
  const roleGateLine = roleGate ? lineOf(app, roleGate.index) : null;

  const endpoints = [];
  const add = ({ roles, ...e }) => {
    const behindGate = gateLine !== null && e.registeredAtLine > gateLine && e.path.startsWith('/api/');
    const extraAuth = e.middleware.filter((n) => AUTH_MW.has(n));
    endpoints.push({
      ...e,
      auth: behindGate ? 'verified Firebase ID token (Bearer)' : 'none',
      intendedRoles: behindGate ? ['analyst'] : ['guest', 'unverified', 'analyst'],
      guest: behindGate ? '401' : '200',
      unverified: behindGate ? '403 email_not_verified' : '200',
      rateLimited: limiterLine !== null && behindGate,
      routeLevelAuth: extraAuth,
      roleCheck: roles ?? (roleGateLine !== null && e.registeredAtLine > roleGateLine ? 'ROLES (any role)' : 'none'),
    });
  };

  // Routes declared directly on the app.
  const prefixRoles = [...app.matchAll(/app\.use\('([^']+)',\s*requireRole\(([^)]*)\)\);/g)].filter((m) => m[1] !== '/api/');
  for (const m of app.matchAll(/app\.(get|post|put|patch|delete)\('([^']+)',\s*([^\n]*)/g)) {
    const line = lineOf(app, m.index);
    add({
      method: m[1].toUpperCase(), path: m[2], middleware: parseHandlers(m[3]),
      handler: `inline handler`, source: `${rel(appFile)}:${line}`, registeredAtLine: line,
      roles: prefixRoles.find((p) => m[2].startsWith(`${p[1]}/`))?.[2],
    });
  }

  // Routers mounted with app.use('/api/x', xRoutes).
  for (const m of app.matchAll(/app\.use\('([^']+)',\s*(?:requireRole\(([^)]*)\),\s*)?(\w+)\)/g)) {
    const file = imports[m[3]];
    if (!file) continue;
    const mountLine = lineOf(app, m.index);
    const text = fs.readFileSync(file, 'utf8');
    for (const r of text.matchAll(/router\.(get|post|put|patch|delete)\('([^']*)',\s*([^\n]*)/g)) {
      const sub = r[2] === '/' ? '' : r[2];
      add({
        method: r[1].toUpperCase(), path: `${m[1]}${sub}`, middleware: parseHandlers(r[3]),
        handler: `${m[2]} inline handler`, source: `${rel(file)}:${lineOf(text, r.index)}`,
        mountedAt: `${rel(appFile)}:${mountLine}`, registeredAtLine: mountLine,
        roles: /requireRole\(([^)]*)\)/.exec(r[3])?.[1] ?? m[2],
      });
    }
  }

  endpoints.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  endpoints.forEach((e, i) => { e.n = i + 1; });
  return {
    endpoints,
    appFile: rel(appFile),
    authGate: gateLine ? `${rel(appFile)}:${gateLine}` : null,
    rateLimit: limiterLine ? `${rel(appFile)}:${limiterLine}` : null,
  };
}

/** A concrete URL for an inventory path (fills :id with a sample value). */
export const samplePath = (p, id = 'MULE01') => p.replace(/:id\b/g, id);
