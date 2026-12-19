import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROLES } from '../src/lib/roles';

// One manual per role, written by scripts/build_user_manual.py into the apps that show it.
const read = (file: string) => readFileSync(path.join(__dirname, '../..', file), 'utf8').replace(/\r\n/g, '\n');

describe('user manuals', () => {
  it.each(ROLES)('%s: the Android app has the same manual as the web console', (role) => {
    const web = read(`web/public/manual/${role}.html`);
    expect(web).toContain('<h1>MuleGraph user manual:');
    expect(read(`mobile/assets/manual/${role}.html`)).toBe(web);
  });

  it('customer: the Android app has the same manual as the portal', () => {
    expect(read('mobile/assets/manual/customer.html')).toBe(read('customer-portal/public/user-manual.html'));
  });
});
