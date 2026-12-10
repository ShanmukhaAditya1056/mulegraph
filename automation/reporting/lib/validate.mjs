// Schema validation against the lead-owned contract (automation/reporting/schema/result.schema.json).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const schemaPath = fileURLToPath(new URL('../schema/result.schema.json', import.meta.url));
export const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));

const ajv = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: true });
addFormats(ajv);
const validateFn = ajv.compile(schema);

/** Returns [] when valid, otherwise human-readable error strings. */
export function validateResult(data) {
  if (validateFn(data)) return [];
  return validateFn.errors.map((e) => `${e.instancePath || '/'} ${e.message}${e.params && e.params.allowedValues ? ` (${e.params.allowedValues.join(', ')})` : ''}`);
}
