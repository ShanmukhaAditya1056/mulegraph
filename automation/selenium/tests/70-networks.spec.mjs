// Network graph: the drawn graph must match GET /api/accounts/:id/network. The QA build exposes
// the cytoscape instance as window.__mgCy.networks (VITE_QA=true), so nodes can be read and tapped.
import assert from 'node:assert/strict';
import { Key } from 'selenium-webdriver';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { AppPage } from '../pages/AppPages.mjs';
import { freshUser, api, rupees } from '../fixtures/index.mjs';

const base = { feature: 'WEB-NETWORKS', module: 'Graph', priority: 'P2', roles: ['analyst'], requires: ['neo4j'], fixtureRef: 'automation/env/seed/data.mjs#neo4jSeedStatements' };
const graphOf = (edges) => {
  const nodes = new Map();
  for (const e of edges) for (const n of [e.source, e.target]) nodes.set(n.id, n);
  return { nodes, edges: edges.length };
};
const cyState = (p) => p.js(() => {
  const cy = window.__mgCy?.networks;
  if (!cy) return null;
  return { nodes: cy.nodes().map((n) => ({ id: n.id(), group: n.data('group') })), edges: cy.edges().length };
});

async function searchGraph(driver, id) {
  const p = new AppPage(driver);
  await p.go('networks');
  await p.type('networks-search', `${id}${Key.ENTER}`);
  return p;
}
async function waitGraph(p, nodeCount) {
  let s = null;
  try {
    await p.driver.wait(async () => { s = await cyState(p); return s && s.nodes.length === nodeCount; }, 15_000);
  } catch { throw new Error(`graph has ${s ? s.nodes.length : 'no'} nodes, expected ${nodeCount}`); }
  return s;
}

describe('network graph', function () {
  const b = useBrowser({ user: () => freshUser('networks') });
  let muleGraph;
  before(async function () { muleGraph = graphOf((await api(b.user, 'GET', '/api/accounts/MULE01/network')).edges); });

  tc({
    ...base, id: 'WEB-NETWORKS-SEARCH-001', title: 'Searching an account draws its one-hop network', priority: 'P1', tags: ['smoke', 'critical'],
    steps: ['Open /networks', 'Search MULE01'], expected: 'The graph has the nodes and edges of GET /api/accounts/MULE01/network (12 nodes, 20 payments)',
  }, async (ctx) => {
    assert.equal(muleGraph.nodes.size, 12);
    assert.equal(muleGraph.edges, 20);
    const p = await searchGraph(b.driver, 'MULE01');
    const s = await waitGraph(p, muleGraph.nodes.size);
    assert.deepEqual(s.nodes.map((n) => n.id).sort(), [...muleGraph.nodes.keys()].sort());
    assert.equal(s.edges, muleGraph.edges);
    ctx.actual = `${s.nodes.length} nodes, ${s.edges} edges`;
  });

  tc({
    ...base, id: 'WEB-NETWORKS-GROUPS-001', title: 'Nodes are coloured as target, suspicious or connected', tags: ['regression'],
    steps: ['Search MULE01', 'Read each node group'], expected: 'MULE01 target; other accounts suspicious when the API puts them in the High tier, otherwise connected',
  }, async (ctx) => {
    const p = await searchGraph(b.driver, 'MULE01');
    const s = await waitGraph(p, muleGraph.nodes.size);
    const group = Object.fromEntries(s.nodes.map((n) => [n.id, n.group]));
    assert.equal(group.MULE01, 'target');
    for (const [id, n] of muleGraph.nodes) if (id !== 'MULE01') assert.equal(group[id], n.tier === 'high' ? 'suspicious' : 'connected', id);
    ctx.actual = `MULE01=${group.MULE01}, CASH01=${group.CASH01}, V01=${group.V01}`;
  });

  tc({
    ...base, id: 'WEB-NETWORKS-NODE-DETAILS-001', title: 'Tapping a node shows that account\'s details', priority: 'P1', tags: ['regression', 'critical'],
    steps: ['Search MULE01', 'Tap node CASH01'], expected: 'Panel for CASH01 with GET /api/accounts/CASH01 totals (10 payments, received ₹98,000, sent ₹0)',
  }, async (ctx) => {
    const acc = await api(b.user, 'GET', '/api/accounts/CASH01');
    const p = await searchGraph(b.driver, 'MULE01');
    await waitGraph(p, muleGraph.nodes.size);
    await p.js(() => { window.__mgCy.networks.getElementById('CASH01').emit('tap'); });
    await p.waitText('networks-node-title', 'CASH01');
    const got = {
      total: await p.text('networks-node-total-transactions'), received: await p.text('networks-node-total-received'), sent: await p.text('networks-node-total-sent'),
    };
    assert.deepEqual(got, {
      total: String(acc.stats.total_tx), received: `₹ ${Number(acc.stats.total_inflow).toLocaleString('en-US')}`, sent: `₹ ${Number(acc.stats.total_outflow).toLocaleString('en-US')}`,
    });
    assert.deepEqual([acc.stats.total_tx, rupees(acc.stats.total_inflow)], [10, '₹98,000']);
    ctx.actual = JSON.stringify(got);
  });

  tc({
    ...base, id: 'WEB-NETWORKS-INVESTIGATE-001', feature: 'WEB-ALERT-TO-CASE', title: '"Investigate" opens the selected account', tags: ['regression'],
    steps: ['Search MULE01', 'Tap CASH01', 'Click Investigate'], expected: 'URL /investigations/CASH01 showing QA Cash-out One',
  }, async (ctx) => {
    const p = await searchGraph(b.driver, 'MULE01');
    await waitGraph(p, muleGraph.nodes.size);
    await p.js(() => { window.__mgCy.networks.getElementById('CASH01').emit('tap'); });
    await p.waitText('networks-node-title', 'CASH01');
    await p.click('networks-investigate');
    await p.waitForPath('/investigations/CASH01');
    await p.waitText('investigation-account-name', 'QA Cash-out One');
    ctx.actual = 'investigation for QA Cash-out One';
  });

  tc({
    ...base, id: 'WEB-NETWORKS-UNKNOWN-001', title: 'An account with no graph shows the empty state', tags: ['regression'],
    steps: ['Search NOPE99'], expected: 'The empty-graph message instead of a graph',
  }, async (ctx) => {
    const p = await searchGraph(b.driver, 'NOPE99');
    await p.visible('networks-graph-empty');
    ctx.actual = 'empty state';
  });

  tc({
    ...base, id: 'WEB-NETWORKS-KPI-001', title: 'The node count card matches the drawn graph', priority: 'P3', tags: ['regression', 'static-ui', 'known-defect'],
    steps: ['Search MULE01', 'Read "Total Nodes"'], expected: 'Total Nodes equals the number of nodes drawn (12)',
    defect: { where: 'web/src/pages/NetworkGraph.tsx', summary: 'The four KPI cards are hard-coded (128 nodes, 542 payments, 12 suspicious, ₹48,76,230) and never reflect data' },
  }, async (ctx) => {
    const p = await searchGraph(b.driver, 'MULE01');
    const s = await waitGraph(p, muleGraph.nodes.size);
    const shown = await p.text('networks-kpi-total-nodes-value');
    ctx.actual = `card ${shown}; graph ${s.nodes.length} nodes`;
    assert.equal(shown, String(s.nodes.length));
  });
});
