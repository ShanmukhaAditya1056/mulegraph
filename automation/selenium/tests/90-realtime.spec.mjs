// Live updates over socket.io and the simulation controls. Runs last: the simulator inserts
// random payments, so nothing after this file may depend on seeded totals.
import assert from 'node:assert/strict';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { AppPage, CasesPage } from '../pages/AppPages.mjs';
import { freshUser, api, transactions } from '../fixtures/index.mjs';

const roles = ['analyst'];
const seeded = new Set(transactions.map((t) => t.transactionId));

describe('realtime and simulation', function () {
  const b = useBrowser({ user: () => freshUser('live') });
  afterEach(async function () { if (b.user) await api(b.user, 'POST', '/api/simulate/stop', {}).catch(() => {}); });

  tc({
    feature: 'WEB-SHARED-RECORD', module: 'Workflow', priority: 'P1', roles, id: 'WEB-SHARED-RECORD-CASE-001',
    title: 'A case another analyst creates appears in an open case list without reloading', tags: ['regression', 'critical'],
    steps: ['Open /cases', 'A second analyst creates a case through the API', 'Wait without reloading'],
    expected: 'The new case row appears (case_created over socket.io), opened by the second analyst', fixtureRef: 'automation/selenium/fixtures/index.mjs#freshUser',
  }, async (ctx) => {
    const p = new CasesPage(b.driver);
    await p.open();
    const other = await freshUser('other');
    const created = await api(other, 'POST', '/api/incidents', { user_id: 'W01', incident_type: 'Realtime QA', description: 'created by API', reported_amount: 1234 });
    await p.visible(`cases-row-${created.case_id}`, 15_000);
    assert.equal(await p.text(`cases-cell-opened-by-${created.case_id}`), other.displayName);
    ctx.actual = `${created.case_id} appeared, opened by ${other.displayName}`;
  });

  tc({
    feature: 'WEB-DATASET', module: 'Simulation', priority: 'P2', roles, id: 'WEB-DATASET-SIMULATION-001', title: 'Simulation can be started and stopped from the Dataset page',
    tags: ['regression'], steps: ['Open /dataset', 'Click Start', 'Click Stop'],
    expected: 'Start: toast "Live fraud simulation started. Check the Dashboard!", title "(ACTIVE)", Start disabled; Stop: toast "Live fraud simulation stopped."',
    fixtureRef: null,
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dataset');
    await p.click('dataset-start-simulation');
    await p.waitText('dataset-snackbar-message', 'Live fraud simulation started. Check the Dashboard!');
    assert.equal(await p.text('dataset-simulation-title'), 'Live Simulation Mode (ACTIVE)');
    assert.equal(await p.enabled('dataset-start-simulation'), false);
    await p.click('dataset-stop-simulation');
    await p.waitText('dataset-snackbar-message', 'Live fraud simulation stopped.');
    assert.equal(await p.text('dataset-simulation-title'), 'Live Simulation Mode');
    ctx.actual = 'started and stopped with matching toasts';
  });

  tc({
    feature: 'WEB-DASHBOARD', module: 'Dashboard', priority: 'P1', roles, id: 'WEB-DASHBOARD-LIVE-001',
    title: 'With the simulation running, new payments appear on the dashboard live', tags: ['regression', 'critical'],
    steps: ['Open /dashboard', 'Click Start Live Simulation', 'Wait for a payment (simulator emits every 3 s)', 'Click Stop'],
    expected: 'A payment that is not in the seed appears in Recent payments without reloading; the button toggles Start/Stop',
    fixtureRef: null,
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dashboard');
    await p.waitText('dashboard-simulation-toggle', 'Start Live Simulation');
    await p.click('dashboard-simulation-toggle');
    await p.waitText('dashboard-simulation-toggle', 'Stop Live Simulation');
    let fresh = [];
    await b.driver.wait(async () => { fresh = (await p.rowIds('dashboard-tx-row-')).filter((id) => !seeded.has(id)); return fresh.length > 0; }, 30_000)
      .catch(() => { throw new Error('no live payment appeared within 30 s'); });
    await p.click('dashboard-simulation-toggle');
    await p.waitText('dashboard-simulation-toggle', 'Start Live Simulation');
    ctx.actual = `live payment ${fresh[0]} appeared`;
  });
});
