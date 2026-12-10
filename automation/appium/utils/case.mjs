// Shorthand for declaring many cases of one feature: defaults for module, roles and tags.
import { tc } from './tc.mjs';

/**
 * const c = cases({ feature: 'AND-DASHBOARD', module: 'Home' });
 * c('AND-DASH-HERO-001', 'Title', { priority: 'P1', tags: ['smoke'], steps: [...], expected: '...' }, async (ctx) => {...});
 */
export function cases(defaults) {
  return (id, title, o, fn) => tc({
    priority: 'P2', tags: ['regression'], roles: ['analyst'], steps: [title], expected: title,
    ...defaults, ...o, id, title,
  }, fn);
}
