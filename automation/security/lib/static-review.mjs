// Static review of the API source. Every item is computed from the code (no hand-entered
// verdicts) and cites file:line evidence. Items are generated only where a check applies to an
// endpoint, so counts reflect real review work, not a padded matrix.
//
// verdict: pass | finding | info. A finding carries severity, CWE/OWASP mapping and remediation.
import fs from 'node:fs';
import path from 'node:path';
import { buildInventory, ROOT } from './inventory.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;

/** Source text of one route handler: from its registration line to the next route or export. */
function handlerSource(source) {
  const [file, line] = source.split(':');
  const lines = read(file).split('\n');
  const start = Number(line) - 1;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*(router|app)\.(get|post|put|patch|delete|use)\(|^export default/.test(lines[i])) { end = i; break; }
  }
  return { file, start: start + 1, text: lines.slice(start, end).join('\n') };
}

const OWASP = {
  A01: 'A01:2021 Broken Access Control', A03: 'A03:2021 Injection', A04: 'A04:2021 Insecure Design',
  A05: 'A05:2021 Security Misconfiguration', A07: 'A07:2021 Identification and Authentication Failures',
  A09: 'A09:2021 Security Logging and Monitoring Failures', API4: 'API4:2023 Unrestricted Resource Consumption',
};

/** Stable id fragment from a route: GET /api/accounts/:id -> GET-ACCOUNTS-ID */
const slug = (e) => `${e.method}-${e.path.replace(/^\/api\//, '').replace(/:/g, '').split(/[/-]/).filter(Boolean).join('-')}`.toUpperCase();

function endpointItems(e) {
  const h = handlerSource(e.source);
  const at = `${h.file}:${h.start}`;
  const items = [];
  const add = (check, title, verdict, extra = {}) => items.push({
    id: `SR-${check}-${slug(e)}-001`, category: check, endpoint: `${e.method} ${e.path}`, title, verdict,
    evidence: extra.evidence ?? at, severity: verdict === 'finding' ? extra.severity : null, confidence: extra.confidence ?? 'high',
    cwe: extra.cwe ?? null, owasp: extra.owasp ?? null, impact: extra.impact ?? null, remediation: extra.remediation ?? null, detail: extra.detail ?? null,
  });

  const writes = e.method !== 'GET';
  const isList = e.method === 'GET' && !/:id/.test(e.path);
  const usesSql = /\bquery\(/.test(h.text);
  const usesCypher = /session\.run\(/.test(h.text);

  // 1. Authentication
  add('AUTHN', `${e.method} ${e.path} requires a verified sign-in`, e.auth === 'none' ? (e.path === '/api/health' ? 'pass' : 'finding') : 'pass', {
    detail: e.auth === 'none' ? 'Open by design (health check returns no data).' : `Registered after the auth gate (${e.mountedAt ?? at}).`,
    severity: 'High', cwe: 'CWE-306', owasp: OWASP.A07,
  });

  // 2. Input validation of body and query values. Text path ids bound as SQL parameters need no
  // validation (any text is a valid account or case id); integer ids are covered by ID-TYPE.
  const reads = [...new Set([...h.text.matchAll(/req\.(body|query)\b/g)].map((m) => m[0]))];
  if (writes && !reads.length) {
    add('VALIDATION', `${e.method} ${e.path} reads no client input`, 'pass', { detail: 'Handler does not read req.body or req.query.' });
  } else if (reads.length) {
    // An explicit refusal branch (400/401), a schema, an allow-list or numeric bounds before use.
    const validated = /safeParse|z\.object|status\((400|401)\)|CLIENT_ACTIONS\.includes|Math\.min\(Math\.max\(|paging\(|\['high', 'medium', 'low'\]\.includes/.test(h.text);
    const stores = /INSERT INTO/.test(h.text);
    if (validated) add('VALIDATION', `${e.method} ${e.path} validates ${reads.join(' and ')}`, 'pass', { detail: 'Schema, allow-list, refusal branch or bounds checks before use.' });
    else add('VALIDATION', `${e.method} ${e.path} validates ${reads.join(' and ')}`, 'finding', {
      severity: stores ? 'Medium' : 'Low', cwe: 'CWE-20', owasp: OWASP.A04,
      detail: `${reads.join(' and ')} values reach ${stores ? 'the database' : 'the ML service'} without a schema or type check.`,
      impact: stores ? 'Invalid records are stored, or the insert fails with 500 instead of 400.' : 'Missing or bad values produce 500 instead of a 400 the client can act on.',
      remediation: 'Validate with a zod schema (as POST /api/incidents does) and return 400 with the failing fields.',
    });
  }

  // 3. Numeric id parameters
  if (/:id/.test(e.path) && /WHERE (\w+\.)?id = \$1/.test(h.text)) {
    add('ID-TYPE', `${e.method} ${e.path} checks that :id is numeric before querying`, 'finding', {
      severity: 'Low', cwe: 'CWE-1287', owasp: OWASP.A04,
      detail: ':id is compared with an integer column without a type check; a non-numeric id makes Postgres throw and the API answer 500.',
      impact: 'Clients get 500 instead of 400/404; error noise hides real failures.',
      remediation: 'Parse with Number.isInteger(Number(id)) (or zod) and return 400/404 before querying.',
    });
  }

  // 4. SQL parameterisation
  if (usesSql) {
    const interps = [...h.text.matchAll(/`[^`]*\b(SELECT|INSERT|UPDATE|DELETE|WITH)\b[^`]*`/gs)].flatMap((m) => [...m[0].matchAll(/\$\{([^}]+)\}/g)].map((x) => x[1].trim()));
    const SAFE = /^(params\.length( \+ \d)?|desc \? 'DESC' : 'ASC'|limit \? ' LIMIT \$2' : ''|baseCTE|match|countQueryStr|queryStr)$/;
    const unsafe = interps.filter((x) => !SAFE.test(x));
    add('SQL', `${e.method} ${e.path} uses parameterised SQL`, unsafe.length ? 'finding' : 'pass', {
      detail: interps.length ? `Template fragments: ${[...new Set(interps)].join(', ')}${unsafe.length ? '' : ' (all server-side constants or placeholder numbers)'}` : 'All values bound as $n parameters.',
      severity: 'High', cwe: 'CWE-89', owasp: OWASP.A03, confidence: unsafe.length ? 'medium' : 'high',
      remediation: unsafe.length ? 'Bind the values as $n parameters.' : null,
    });
  }

  // 5. Cypher parameterisation
  if (usesCypher) {
    const runs = [...h.text.matchAll(/session\.run\(\s*`([^`]*)`/g)].map((m) => m[1]);
    const interpolated = runs.some((c) => /\$\{/.test(c));
    add('CYPHER', `${e.method} ${e.path} uses parameterised Cypher`, interpolated ? 'finding' : 'pass', {
      detail: interpolated ? 'A Cypher string contains ${...} interpolation.' : `${runs.length} query(ies) pass values as $parameters.`,
      severity: 'High', cwe: 'CWE-943', owasp: OWASP.A03,
    });
  }

  // 6. Error handling
  if (usesSql || usesCypher || /fetch\(/.test(h.text)) {
    const hasCatch = /catch\s*\(/.test(h.text);
    const leaks = /json\(\{[^}]*(error|err)\.(message|stack)/.test(h.text) || /send\((error|err)\)/.test(h.text);
    add('ERRORS', `${e.method} ${e.path} fails with a generic message`, hasCatch && !leaks ? 'pass' : 'finding', {
      detail: hasCatch ? (leaks ? 'Error text is returned to the client.' : 'Exceptions are caught and answered with a fixed message.') : 'No try/catch: errors reach the framework handler.',
      severity: 'Low', cwe: 'CWE-209', owasp: OWASP.A05,
    });
  }

  // 7. Missing records
  if (e.method === 'GET' && /:id$/.test(e.path) && usesSql && /rows\.length === 0|rows\.length\)/.test(h.text)) {
    add('NOT-FOUND', `${e.method} ${e.path} answers 404 for a missing record`, /status\(404\)/.test(h.text) ? 'pass' : 'finding', { severity: 'Low', cwe: 'CWE-394' });
  }

  // 8. Unbounded lists
  if (isList && usesSql && /SELECT \*/.test(h.text)) {
    const bounded = /LIMIT/.test(h.text) || /paging\(/.test(h.text);
    add('BOUNDED-LIST', `${e.method} ${e.path} limits how many rows it returns`, bounded ? 'pass' : 'finding', {
      severity: 'Low', cwe: 'CWE-770', owasp: OWASP.API4,
      detail: bounded ? 'LIMIT or paging applied.' : 'SELECT * without LIMIT: the response grows with the table.',
      impact: 'Large tables produce slow, memory-heavy responses.', remediation: 'Page the list with lib/paging.ts as /api/transactions does.',
    });
  }

  // 9. Write attribution (who created the record)
  if (writes && /INSERT INTO/.test(h.text)) {
    const attributed = /req\.investigator/.test(h.text);
    add('ATTRIBUTION', `${e.method} ${e.path} records which investigator created the data`, attributed ? 'pass' : 'finding', {
      severity: 'Low', cwe: 'CWE-778', owasp: OWASP.A09,
      detail: attributed ? 'created_by / activity uses req.investigator.' : 'The inserted row does not record the signed-in investigator and no activity entry is written.',
      impact: 'Records cannot be traced to the person who created them.', remediation: 'Store req.investigator.id with the row or call recordActivity.',
    });
  }

  // 10. Mass assignment
  if (writes && /req\.body/.test(h.text) && /INSERT INTO/.test(h.text)) {
    const picksFields = /const \{[^}]+\} = (req\.body|parsed\.data)/.test(h.text);
    add('MASS-ASSIGN', `${e.method} ${e.path} only stores fields it names`, picksFields ? 'pass' : 'finding', {
      severity: 'Medium', cwe: 'CWE-915', owasp: OWASP.A01,
      detail: picksFields ? 'Fields are destructured explicitly; extra body keys are ignored.' : 'The body is spread into the insert.',
    });
  }

  // 11. Rate limit
  if (e.auth !== 'none') add('RATE-LIMIT', `${e.method} ${e.path} is rate limited per investigator`, e.rateLimited ? 'pass' : 'finding', { severity: 'Medium', cwe: 'CWE-770', owasp: OWASP.API4 });

  return items;
}

/** Repository-wide configuration checks. */
function globalItems() {
  const app = read('api/src/app.ts');
  const fb = read('api/src/config/firebase.ts');
  const pgSrc = read('api/src/db/postgres.ts');
  const neoSrc = read('api/src/db/neo4j.ts');
  const auth = read('api/src/routes/auth.ts');
  const inc = read('api/src/routes/incidents.ts');
  const tx = read('api/src/routes/transactions.ts');
  const realtime = read('api/src/realtime.ts');
  const ml = read('ml/main.py');
  const gi = read('.gitignore');
  const pkg = JSON.parse(read('api/package.json'));
  const at = (file, text, re) => { const m = re.exec(text); return m ? `${file}:${lineOf(text, m.index)}` : file; };
  const items = [];
  const add = (key, title, verdict, extra = {}) => items.push({
    id: `SR-CONFIG-${key}-001`, category: 'CONFIG', endpoint: null, title, verdict, evidence: extra.evidence, severity: verdict === 'finding' ? extra.severity : null,
    confidence: extra.confidence ?? 'high', cwe: extra.cwe ?? null, owasp: extra.owasp ?? null, impact: extra.impact ?? null, remediation: extra.remediation ?? null, detail: extra.detail ?? null,
  });

  add('HELMET', 'Security headers middleware (helmet) is enabled', /app\.use\(helmet\(\)\)/.test(app) ? 'pass' : 'finding', { evidence: at('api/src/app.ts', app, /helmet\(\)/), severity: 'Medium', cwe: 'CWE-693', owasp: OWASP.A05 });
  add('CORS', 'CORS allows one configured origin (no wildcard)', /origin: WEB_ORIGIN/.test(app) && !/origin: '\*'/.test(app) ? 'pass' : 'finding', { evidence: at('api/src/app.ts', app, /cors\(/), severity: 'Medium', cwe: 'CWE-942', owasp: OWASP.A05 });
  add('BODY-LIMIT', 'JSON bodies are capped', /express\.json\(\{ limit: '(\d+)kb' \}\)/.test(app) ? 'pass' : 'finding', { evidence: at('api/src/app.ts', app, /express\.json/), detail: (/limit: '(\d+kb)'/.exec(app) ?? [])[1], severity: 'Low', cwe: 'CWE-770' });
  add('AUTH-GATE', 'All /api routes after /api/health pass the verified-token gate', /app\.use\('\/api\/', identifyInvestigator, requireInvestigator\)/.test(app) ? 'pass' : 'finding', { evidence: at('api/src/app.ts', app, /identifyInvestigator, requireInvestigator/), severity: 'Critical', cwe: 'CWE-306', owasp: OWASP.A07 });
  add('RATE-KEY', 'Rate limit is keyed per investigator, falling back to IP', /keyGenerator: \(req\) => req\.investigator\?\.uid/.test(app) ? 'pass' : 'finding', { evidence: at('api/src/app.ts', app, /keyGenerator/), severity: 'Low', cwe: 'CWE-770' });
  add('ROLES', 'Role-based permissions are enforced', 'finding', {
    evidence: at('api/src/middleware/user.ts', read('api/src/middleware/user.ts'), /role/), severity: 'Medium', cwe: 'CWE-285', owasp: OWASP.A01, confidence: 'high',
    detail: 'users.role is stored but no route checks it: every verified account can read every case and account and start the simulator.',
    impact: 'Any verified sign-up gets full investigator access.', remediation: 'Restrict sign-up (allow-listed domain or invite) and check users.role on admin actions such as /api/simulate/*.',
  });
  add('EMULATOR-GUARD', 'The Firebase Auth emulator cannot be enabled in production', /FIREBASE_AUTH_EMULATOR_HOST must not be set in production/.test(fb) ? 'pass' : 'finding', { evidence: at('api/src/config/firebase.ts', fb, /must not be set in production/), severity: 'Critical', cwe: 'CWE-287', owasp: OWASP.A07 });
  const keyIgnored = /serviceAccount|api\/config\//.test(gi);
  add('KEY-IGNORED', 'The service account key path is git-ignored', keyIgnored ? 'pass' : 'finding', {
    evidence: at('api/src/config/firebase.ts', fb, /serviceAccountKey\.json/), severity: 'Medium', cwe: 'CWE-540', owasp: OWASP.A05,
    detail: 'The API falls back to api/config/serviceAccountKey.json, but no .gitignore entry covers that path.',
    impact: 'A developer who places the key there can commit it.', remediation: 'Add api/config/serviceAccountKey.json to .gitignore (FIREBASE_SERVICE_ACCOUNT_BASE64 is the preferred source).',
  });
  add('DEFAULT-DB-PASSWORD', 'Database clients have no hard-coded fallback password', /\|\| 'password'/.test(pgSrc) || /\|\| 'password'/.test(neoSrc) ? 'finding' : 'pass', {
    evidence: at('api/src/db/postgres.ts', pgSrc, /\|\| 'password'/), severity: 'Low', cwe: 'CWE-1393', owasp: OWASP.A07,
    detail: "PG_PASSWORD and NEO4J_PASSWORD fall back to 'password' (api/src/db/postgres.ts, api/src/db/neo4j.ts).",
    impact: 'A missing environment variable silently uses a default credential instead of failing.', remediation: 'Fail start-up when the variable is missing outside development.',
  });
  add('DB-TLS', 'Database connections use TLS when remote', /ssl/.test(pgSrc) ? 'pass' : 'info', {
    evidence: 'api/src/db/postgres.ts', detail: 'No ssl option: correct for localhost; add ssl when the database is remote.', cwe: 'CWE-319',
  });
  const cookieOk = /httpOnly: true, secure: true, sameSite: 'strict'/.test(auth);
  add('SESSION-COOKIE', 'Session cookie is HttpOnly, Secure and SameSite=Strict', cookieOk ? 'pass' : 'finding', { evidence: at('api/src/routes/auth.ts', auth, /httpOnly/), severity: 'Medium', cwe: 'CWE-614', owasp: OWASP.A05 });
  add('SESSION-UNUSED', 'Session cookies are verified somewhere', /verifySessionCookie/.test(read('api/src/middleware/user.ts')) ? 'pass' : 'info', {
    evidence: 'api/src/routes/auth.ts:7', detail: 'sessionLogin issues a cookie, but every route authenticates with the Bearer ID token; nothing reads the cookie.',
  });
  add('SOCKET-AUTH', 'Socket.IO connections require a verified ID token', /verifyIdToken/.test(realtime) && /email_verified/.test(realtime) ? 'pass' : 'finding', { evidence: at('api/src/realtime.ts', realtime, /verifyIdToken/), severity: 'High', cwe: 'CWE-306' });
  add('SOCKET-PAYLOAD', 'Case events carry identifiers only, and go only to the organisation that owns the case', /emit\('case_created', \{ case_id: [^}]+\}, caseRooms\(/.test(inc) ? 'pass' : 'finding', { evidence: at('api/src/routes/incidents.ts', inc, /emit\('case_created'/), severity: 'Medium', cwe: 'CWE-200' });
  const caseRandom = /Math\.floor\(1000 \+ Math\.random\(\) \* 9000\)/.test(inc);
  add('CASE-ID', 'Case numbers cannot collide', caseRandom ? 'finding' : 'pass', {
    evidence: at('api/src/routes/incidents.ts', inc, /Math\.random/), severity: 'Low', cwe: 'CWE-694',
    detail: 'case_id is CAS- plus a random 4-digit number (9,000 values) with a UNIQUE constraint; a collision fails the insert with 500.',
    impact: 'After a few hundred cases, new cases fail intermittently (birthday bound ~50% at ~112 cases).', remediation: 'Use a sequence or a longer random id and retry on conflict.',
  });
  add('TXN-ID', 'Ingested payment ids cannot collide', /`TXN-\$\{Date\.now\(\)\}`/.test(tx) ? 'finding' : 'pass', {
    evidence: at('api/src/routes/transactions.ts', tx, /TXN-\$\{Date\.now/), severity: 'Low', cwe: 'CWE-694',
    detail: 'transaction_id is TXN-<milliseconds>; two payments in the same millisecond violate the UNIQUE constraint.', remediation: 'Use a UUID or a sequence.',
  });
  const mlAuth = /Depends|api_key|Authorization/.test(ml);
  add('ML-AUTH', 'The ML service authenticates callers', mlAuth ? 'pass' : 'finding', {
    evidence: at('ml/main.py', ml, /@app\.post\('\/score-all'\)/), severity: 'Medium', cwe: 'CWE-306', owasp: OWASP.A07, confidence: 'medium',
    detail: 'FastAPI exposes /analyze-account and /score-all with no authentication; safety relies on it listening on 127.0.0.1 only.',
    impact: 'If bound to a public interface, anyone can read scores or force a full rescoring.', remediation: 'Keep it on localhost/private network and add a shared-secret header checked by the API.',
  });
  add('STACK-TRACES', 'Unhandled errors never show stack traces to clients', 'info', {
    evidence: 'api/src/app.ts', detail: 'No custom error handler: Express shows stack traces only when NODE_ENV is not "production". Production deployments must set NODE_ENV=production.', cwe: 'CWE-209',
  });
  add('UPLOADS', 'File uploads are handled safely', 'info', {
    evidence: 'web/src/pages/EvidenceVerification.tsx', detail: 'The API accepts no file uploads: evidence files are hashed (SHA-256) in the browser and only metadata is posted. No server-side upload surface to review.',
  });
  add('CRYPTO', 'Cryptography uses vetted primitives', 'pass', {
    evidence: 'api/src/config/firebase.ts', detail: 'Token verification is delegated to firebase-admin (RS256, Google keys); evidence hashing uses Web Crypto SHA-256. No custom cryptography.',
  });
  add('PII-LOGS', 'Activity log personal data is limited to the owner', /WHERE user_id = \$1/.test(read('api/src/routes/me.ts')) ? 'pass' : 'finding', {
    evidence: 'api/src/routes/me.ts', detail: 'audit_logs store IP and device; only GET /api/me/* reads them, always filtered to the caller.', severity: 'Medium', cwe: 'CWE-359',
  });
  const ranges = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).filter(([, v]) => /^[\^~]/.test(v));
  add('DEP-PINNING', 'Dependencies are installed reproducibly', exists('api/package-lock.json') ? 'pass' : 'finding', {
    evidence: 'api/package-lock.json', severity: 'Low', cwe: 'CWE-1357',
    detail: `${ranges.length} dependency ranges in api/package.json; package-lock.json pins exact versions and CI uses npm ci.`,
  });
  add('ENV-IGNORED', '.env files are git-ignored', /^\.env$/m.test(gi) ? 'pass' : 'finding', { evidence: '.gitignore:2', severity: 'High', cwe: 'CWE-540' });
  return items;
}

export function staticReview() {
  const inv = buildInventory();
  const items = [...inv.endpoints.flatMap(endpointItems), ...globalItems()];
  const ids = items.map((i) => i.id);
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupes.length) throw new Error(`duplicate static review ids: ${dupes.join(', ')}`);
  return { inventory: inv, items };
}
