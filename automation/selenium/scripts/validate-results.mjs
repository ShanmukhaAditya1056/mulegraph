#!/usr/bin/env node
// Validates a results file against the QA result contract (automation/reporting/schema).
//   node scripts/validate-results.mjs [file]   (default: <QA_RESULTS_DIR>/selenium.results.json)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { cfg, ROOT } from '../config/index.mjs';

const SCHEMA = path.join(ROOT, 'automation', 'reporting', 'schema', 'result.schema.json');

export function validateResult(doc) {
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: true });
  addFormats(ajv);
  const validate = ajv.compile(JSON.parse(fs.readFileSync(SCHEMA, 'utf8')));
  return validate(doc) ? [] : validate.errors.map((e) => `${e.instancePath} ${e.message}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.resolve(process.argv[2] ?? path.join(cfg.resultsDir, 'selenium.results.json'));
  const errors = validateResult(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (errors.length) { console.error(`${file} does not match the schema:\n  ${errors.join('\n  ')}`); process.exit(1); }
  console.log(`${file} matches result contract v1.0`);
}
