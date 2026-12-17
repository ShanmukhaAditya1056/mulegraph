// Page objects for the signed-in pages. Each knows its route and one element that proves it rendered.
import { BasePage } from './BasePage.mjs';
import { cfg } from '../config/index.mjs';

export const ROUTES = {
  dashboard: { path: '/dashboard', ready: 'dashboard-kpi-total-transactions-value' },
  cases: { path: '/cases', ready: 'cases-table' },
  transactions: { path: '/transactions', ready: 'transactions-table' },
  networks: { path: '/networks', ready: 'networks-search' },
  timeline: { path: '/timeline', ready: 'timeline-search' },
  explanation: { path: '/explanation', ready: 'explanation-search' },
  investigations: { path: '/investigations', ready: 'investigation-search' },
  evidence: { path: '/evidence', ready: 'evidence-upload-button' },
  reports: { path: '/reports', ready: 'reports-generate' },
  analytics: { path: '/analytics', ready: 'analytics-heading' },
  dataset: { path: '/dataset', ready: 'dataset-simulation-title' },
  settings: { path: '/settings', ready: 'settings-heading' },
  admin: { path: '/admin', ready: 'admin-heading' },
};

export class AppPage extends BasePage {
  async go(name, query = '') {
    const r = ROUTES[name];
    await super.open(`${r.path}${query}`); // BasePage.open: subclasses override open() with no arguments
    await this.visible(r.ready);
  }
  async nav(name) {
    await this.click(`nav-${name}`);
    await this.waitForPath(ROUTES[name].path);
    await this.visible(ROUTES[name].ready);
  }
  async logout() { await this.click('nav-logout'); await this.waitForPath('/login'); }
}

export class CasesPage extends AppPage {
  async open() { await this.go('cases'); await this.loaded(); }
  /** The first fetch has finished: rows or the empty state are shown, and no loading row. */
  async loaded() { await settled(this, 'cases'); }
  async rows() { return this.rowIds('cases-row-'); }
  async search(q) { await this.type('cases-search', q); }
  async filterStatus(option) { await this.click('cases-status-filter'); await this.click(`cases-status-option-${option}`); }
  async filterRisk(option) { await this.click('cases-risk-filter'); await this.click(`cases-risk-option-${option}`); }
  async paginationText() { return (await (await this.visible('cases-pagination')).getText()).replace(/\s+/g, ' '); }
  async openCreate() { await this.click('cases-create-button'); await this.visible('cases-create-dialog'); }
  async fillCreate({ userId = '', type = '', description = '', amount = '' }) {
    if (userId) await this.type('cases-create-user-id', userId);
    if (type) await this.type('cases-create-incident-type', type);
    if (description) await this.type('cases-create-description', description);
    if (amount !== '') await this.type('cases-create-amount', String(amount));
  }
}

export class TransactionsPage extends AppPage {
  async open() { await this.go('transactions'); await settled(this, 'transactions'); }
  async rows() { return this.rowIds('transactions-row-'); }
}

/** Waits until a list page shows rows or its empty state and is not loading. "Loading gone"
 * alone is true before the first fetch starts, which let tests act on an empty table. */
async function settled(page, prefix) {
  await page.driver.wait(async () => !(await page.exists(`${prefix}-loading`))
    && ((await page.rowIds(`${prefix}-row-`)).length > 0 || (await page.exists(`${prefix}-empty`))), cfg.timeouts.wait, `${prefix} list did not load`);
}

/** Pagination controls (MUI TablePagination) inside a container testid. */
export async function nextPage(page, containerId) {
  const container = await page.visible(containerId);
  const btn = await container.findElement({ css: 'button[aria-label="Go to next page"]' });
  await page.driver.wait(() => btn.isEnabled(), cfg.timeouts.wait, 'next-page button stayed disabled');
  await btn.click();
}
export async function setRowsPerPage(page, containerId, n) {
  const container = await page.visible(containerId);
  await (await container.findElement({ css: '[role="combobox"]' })).click();
  const opt = await page.driver.wait(async () => {
    const els = await page.driver.findElements({ css: `li[role="option"][data-value="${n}"]` });
    return els[0] ?? null;
  }, cfg.timeouts.wait, `rows-per-page option ${n} not shown`);
  await opt.click();
}
