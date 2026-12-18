// Screen helpers for the Flutter app. Elements are found by the QA identifiers from
// mobile/lib/widgets/test_ids.dart (listed in automation/testids/android.json): Flutter exposes
// each one as the node's resource-id, and the visible text of that node as its content-desc
// (text fields keep their value in text; wrappers such as buttons carry it on child nodes).
//
// Speed: on this stack one UiAutomator element query costs about as much as reading the whole
// screen (~0.7 s), so the helpers read the screen once (snap) and answer from it, and tap by
// the node's coordinates. Only typing uses a real element.
import { cfg, APP_ID } from '../config/index.mjs';
import { resetApp } from '../utils/driver.mjs';

const ENT = { '&#10;': '\n', '&#13;': '\r', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>', '&amp;': '&' };
const decode = (s) => s.replace(/&#10;|&#13;|&quot;|&apos;|&lt;|&gt;|&amp;/g, (m) => ENT[m]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Parses a UiAutomator page source into nodes (document order) with parent/child links. */
export function parseNodes(xml) {
  const nodes = [];
  const stack = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z0-9_.$]+)((?:\s+[a-zA-Z0-9_:-]+="[^"]*")*)\s*(\/?)>/g)) {
    if (m[1]) { stack.pop(); continue; }
    if (m[2] === 'hierarchy') { if (!m[4]) stack.push(null); continue; }
    const a = {};
    for (const x of m[3].matchAll(/([a-zA-Z0-9_:-]+)="([^"]*)"/g)) a[x[1]] = decode(x[2]);
    const b = (a.bounds ?? '').match(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
    const n = {
      cls: m[2], package: a.package ?? '', id: a['resource-id'] ?? '', desc: a['content-desc'] ?? '', text: a.text ?? '',
      checked: a.checked === 'true', selected: a.selected === 'true', enabled: a.enabled !== 'false',
      password: a.password === 'true', clickable: a.clickable === 'true', bounds: b ? b.slice(1).map(Number) : null,
      kids: [],
    };
    const parent = stack.at(-1);
    if (parent) parent.kids.push(n);
    nodes.push(n);
    if (!m[4]) stack.push(n);
  }
  for (const n of nodes) n.label = labelOf(n);
  return nodes;
}

/** Own text, else the texts of the nearest descendants that have one, one per line. */
function labelOf(n) {
  if (n.desc || n.text) return n.desc || n.text;
  const parts = [];
  const walk = (k) => { if (k.desc || k.text) parts.push(k.desc || k.text); else k.kids.forEach(walk); };
  n.kids.forEach(walk);
  return parts.join('\n');
}

const signature = (nodes) => nodes.filter((n) => n.id || n.desc).map((n) => `${n.id}|${n.desc}|${n.bounds?.[1]}`).join('\n');

export class App {
  constructor(driver) {
    this.d = driver;
    this.size = null;
  }

  static sel(id) { return `android=new UiSelector().resourceId("${id}")`; }
  el(id) { return this.d.$(App.sel(id)); }

  async windowSize() {
    this.size ??= await this.d.getWindowSize();
    return this.size;
  }

  /** Reads the screen once. */
  async snap() {
    let xml = '', failed = false;
    // While the app starts, or a screen animates without pause (onboarding), UiAutomator can time out
    // reading the whole window; callers then fall back to single-element queries.
    try { xml = await this.d.getPageSource(); } catch (e) { if (!/AccessibilityNodeInfo|stale|not.*found/i.test(e.message)) throw e; failed = true; }
    const nodes = parseNodes(xml);
    const byId = new Map();
    for (const n of nodes) if (n.id) { if (!byId.has(n.id)) byId.set(n.id, []); byId.get(n.id).push(n); }
    return { nodes, byId, failed, get: (id) => byId.get(id)?.[0] ?? null, sig: failed ? `failed:${Date.now()}` : signature(nodes) };
  }

  /** Polls the screen until `id` is on it; returns the node. */
  async wait(id, timeout = cfg.timeouts.wait) {
    const end = Date.now() + timeout;
    for (;;) {
      const n = await this.find(await this.snap(), id);
      if (n) return n;
      if (Date.now() > end) throw new Error(`"${id}" did not appear within ${timeout} ms`);
      await sleep(250);
    }
  }

  async exists(id, timeout = 0) {
    try { await this.wait(id, timeout); return true; } catch { return false; }
  }

  async gone(id, timeout = cfg.timeouts.wait) {
    const end = Date.now() + timeout;
    while ((await this.snap()).get(id)) {
      if (Date.now() > end) throw new Error(`"${id}" was still shown after ${timeout} ms`);
      await sleep(250);
    }
  }

  /** The node's visible text: its content-desc, its text, or its children's texts. */
  async desc(id, timeout) { return (await this.wait(id, timeout)).label; }

  /** Polls desc(id) until it equals `want` (or matches it, for a RegExp); returns the last value read. */
  async waitDesc(id, want, timeout = cfg.timeouts.wait) {
    const ok = (v) => (want instanceof RegExp ? want.test(v) : v === want);
    const end = Date.now() + timeout;
    let last = '';
    do {
      const n = await this.find(await this.snap(), id);
      if (n) { last = n.label; if (ok(last)) return last; }
      await sleep(250);
    } while (Date.now() < end);
    return last;
  }

  /** A node attribute: selected, checked, enabled, password, clickable, text, desc. */
  async attr(id, name) {
    const n = await this.wait(id);
    return String(n[name === 'content-desc' ? 'desc' : name]);
  }

  /** The first line of visible text on screen that starts with `prefix`, or null. */
  async textShown(prefix, timeout = cfg.timeouts.wait) {
    const end = Date.now() + timeout;
    do {
      for (const n of (await this.snap()).nodes) {
        const line = n.desc.split('\n').find((l) => l.startsWith(prefix));
        if (line) return line;
      }
      await sleep(250);
    } while (Date.now() < end);
    return null;
  }

  /** Waits until one of the ids is shown (a screen's loaded, empty or error state); returns it. */
  async loaded(ids, timeout = cfg.timeouts.wait) {
    const end = Date.now() + timeout;
    do {
      const s = await this.snap();
      const hit = ids.find((id) => s.get(id));
      if (hit) return hit;
      await sleep(250);
    } while (Date.now() < end);
    throw new Error(`none of ${ids.join(', ')} appeared within ${timeout} ms`);
  }

  /** One element, read through UiAutomator directly (when the whole window cannot be read). */
  /**
   * The node from a screen read, else a direct UiAutomator lookup. The page source can come back
   * empty while the app is busy, and a node is missing from it when its label does not parse (for
   * example text with double quotes); asking for the element by id reads the same node.
   */
  async find(s, id) {
    return s.get(id) ?? await this.query(id).catch((e) => {
      if (/AccessibilityNodeInfo|stale|no such element|not.*found/i.test(e.message)) return null;
      throw e;
    });
  }

  async query(id) {
    const e = await this.el(id);
    if (!(await e.isExisting())) return null;
    const desc = (await e.getAttribute('content-desc')) || '', text = (await e.getAttribute('text')) || '';
    const r = await this.d.getElementRect(e.elementId);
    return { id, desc, text, label: desc || text, selected: (await e.getAttribute('selected')) === 'true', bounds: [r.x, r.y, r.x + r.width, r.y + r.height], kids: [] };
  }

  // ---------- gestures ----------

  async tapAt(x, y) {
    await this.d.action('pointer', { parameters: { pointerType: 'touch' } })
      .move({ x: Math.round(x), y: Math.round(y) }).down().pause(60).up().perform();
  }

  /** Drags the page; 'down' reveals what is below. The pause before release stops any fling. */
  async swipe(direction = 'down', fraction = 0.45) {
    const { width, height } = await this.windowSize();
    const x = Math.round(width / 2);
    const from = Math.round(height * (direction === 'down' ? 0.72 : 0.28));
    const to = from + Math.round(height * fraction) * (direction === 'down' ? -1 : 1);
    await this.d.action('pointer', { parameters: { pointerType: 'touch' } })
      .move({ x, y: from }).down().pause(40).move({ x, y: to, duration: 280 }).pause(200).up().perform();
  }

  async toTop() {
    let prev = null;
    for (let i = 0; i < 15; i++) {
      const s = await this.snap();
      if (s.sig === prev) return;
      prev = s.sig;
      await this.swipe('up', 0.6);
    }
  }

  /** Finds a node, scrolling down then up through the page if it is not on screen, and brings it clear of the bars. */
  async scrollTo(id, timeout = 3000) {
    let n = null;
    try { n = await this.wait(id, timeout); } catch { /* search by scrolling */ }
    // An open keyboard covers the lower part of the page, where swipes start; close it first.
    if (!n) await this.hideKeyboard();
    for (const dir of n ? [] : ['down', 'up']) {
      let prev = null;
      for (let i = 0; i < 20 && !n; i++) {
        await this.swipe(dir);
        const s = await this.snap();
        n = s.get(id);
        if (s.sig === prev) break;
        prev = s.sig;
      }
      if (n) break;
    }
    if (!n) throw new Error(`"${id}" is not on this screen, even after scrolling`);
    const { height } = await this.windowSize();
    const cy = n.bounds ? (n.bounds[1] + n.bounds[3]) / 2 : height / 2;
    if (!id.startsWith('nav_') && (cy > height * 0.8 || cy < height * 0.12 || await this.underFab(n))) {
      await this.swipe(cy > height / 2 ? 'down' : 'up', 0.25);
      n = (await this.snap()).get(id) ?? n;
    }
    return n;
  }

  /** Whether the floating "Open a case" button covers part of node `n`, so a tap on it would hit the button. */
  async underFab(n) {
    const f = (await this.snap()).get('fab_open_case');
    if (!f?.bounds || !n.bounds || n.id === 'fab_open_case') return false;
    const [a, b] = [n.bounds, f.bounds];
    return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  }

  async tap(id, timeout) {
    const n = await this.scrollTo(id, timeout);
    if (!n.bounds) throw new Error(`"${id}" has no bounds`);
    await this.tapAt((n.bounds[0] + n.bounds[2]) / 2, (n.bounds[1] + n.bounds[3]) / 2);
  }

  /** Types into a text field, replacing what it held. */
  async type(id, value) {
    await this.scrollTo(id);
    const e = await this.el(id);
    await e.click();
    await e.clearValue();
    if (value !== '') await e.setValue(value);
  }

  async hideKeyboard() {
    if (await this.d.isKeyboardShown().catch(() => false)) await this.d.hideKeyboard().catch(() => {});
  }

  async back() { await this.d.back(); }

  /**
   * Scrolls the page from the top to the bottom and returns every node whose id starts with
   * `prefix`, in first-seen order, with how many nodes had that id on one screen (dupes).
   */
  async scan(prefix, { fromTop = true, maxScrolls = 25 } = {}) {
    await this.hideKeyboard();
    if (fromTop) await this.toTop();
    const seen = new Map();
    let prev = null;
    for (let i = 0; i <= maxScrolls; i++) {
      const s = await this.snap();
      // Swiping past a screen that could not be read would skip its rows.
      if (s.failed) { await sleep(300); continue; }
      for (const [id, list] of s.byId) {
        if (!id.startsWith(prefix)) continue;
        if (!seen.has(id)) seen.set(id, { ...list[0], dupes: list.length });
        else seen.get(id).dupes = Math.max(seen.get(id).dupes, list.length);
      }
      if (s.sig === prev) break;
      prev = s.sig;
      await this.swipe('down');
    }
    return [...seen.values()];
  }

  // ---------- flows ----------

  /** Clears app data and starts the app at the onboarding screen. */
  async fresh() {
    resetApp();
    // Poll the launcher controls directly while Flutter starts and exposes its first semantics tree.
    // A busy emulator can raise an "isn't responding" dialog over the app; tap Wait and keep polling,
    // and name the dialog in the log and in the error so the report shows which app was stuck.
    const anrs = [];
    const end = Date.now() + cfg.timeouts.launch;
    do {
      try {
        const element = await this.el('onboarding_sign_in');
        if (await element.isExisting()) return;
        const wait = await this.el('android:id/aerr_wait');
        if (await wait.isExisting()) {
          const title = await (await this.el('android:id/alertTitle')).getText().catch(() => 'unknown');
          anrs.push(title);
          console.warn(`[appium] dismissed system dialog during launch: ${title}`);
          await wait.click();
        }
      } catch (error) {
        if (!/AccessibilityNodeInfo|stale|no such element/i.test(error.message)) throw error;
      }
      await sleep(350);
    } while (Date.now() < end);

    const nodes = (await this.snap()).nodes;
    const packages = [...new Set(nodes.map((node) => node.package).filter(Boolean))];
    const visibleIds = nodes.map((node) => node.id).filter(Boolean).slice(0, 12);
    const dialogs = anrs.length ? `; dialogs dismissed: ${anrs.join(' | ')}` : '';
    throw new Error(`Onboarding did not appear (windows: ${packages.join(', ') || 'none'}; IDs: ${visibleIds.join(', ') || 'none'}${dialogs})`);
  }

  /** Restarts the app process, keeping its data (the signed-in user, recent checks). */
  async relaunch() {
    await this.d.execute('mobile: terminateApp', { appId: APP_ID });
    await this.d.execute('mobile: activateApp', { appId: APP_ID });
  }

  async fillLogin(email, password) {
    await this.type('login_email', email);
    await this.type('login_password', password);
    await this.hideKeyboard();
  }

  /** Fresh app, sign in through the UI, wait for the home tab. */
  async signIn(user, { expect = 'nav_home' } = {}) {
    await this.fresh();
    await this.tap('onboarding_sign_in');
    await this.wait('login_email');
    await this.fillLogin(user.email, user.password);
    await this.tap('login_sign_in');
    await this.wait(expect, cfg.timeouts.launch);
  }

  /**
   * Bottom tab: home, check_upi, mule_rings, alerts. The bar does not scroll, so this waits for it
   * instead of swiping; if a pushed screen or the keyboard hides it, it goes back to Home first.
   */
  async tab(name) {
    await this.hideKeyboard();
    let n = await this.wait(`nav_${name}`, cfg.timeouts.short).catch(() => null);
    if (!n) {
      await this.home();
      if (name === 'home') return;
      n = await this.wait(`nav_${name}`, cfg.timeouts.wait);
    }
    if (!n.bounds) throw new Error(`"nav_${name}" has no bounds`);
    await this.tapAt((n.bounds[0] + n.bounds[2]) / 2, (n.bounds[1] + n.bounds[3]) / 2);
  }

  /** Opens an account through the Check UPI tab, as an investigator would. */
  async openAccount(query, accountId = query) {
    await this.home();
    await this.tab('check_upi');
    await this.type('check_upi_query', query);
    await this.hideKeyboard();
    await this.tap('check_upi_check');
    let title = await this.waitDesc('account_investigation_title', accountId, cfg.timeouts.short);
    // A tap made while the keyboard was still closing can land beside the button, which then still
    // shows; tap it again where it is now.
    if (title !== accountId && await this.exists('check_upi_check')) await this.tap('check_upi_check');
    if (title !== accountId) title = await this.waitDesc('account_investigation_title', accountId);
    if (title !== accountId) throw new Error(`Check UPI "${query}" opened "${title || 'nothing'}", expected account ${accountId}`);
    await this.loaded(['account_investigation_open_case', 'account_investigation_no_payments_title', 'account_investigation_error_title']);
  }

  /** Pops pushed screens until the bottom navigation is visible again, then opens Home at the top. */
  async home() {
    await this.hideKeyboard();
    // Taps the Home tab where it was just seen; looking it up a second time can miss it while a
    // screen is still closing.
    const tapHome = async (n) => {
      if (!n.bounds) return this.tab('home');
      await this.tapAt((n.bounds[0] + n.bounds[2]) / 2, (n.bounds[1] + n.bounds[3]) / 2);
    };
    for (let i = 0; i < 6; i++) {
      await this.hideKeyboard(); // the keyboard covers the bottom navigation
      const n = await this.wait('nav_home', 2000).catch(() => null);
      if (n) return tapHome(n);
      // Back from the first screen would leave the app; stop before that.
      if (await this.d.execute('mobile: getCurrentPackage').catch(() => APP_ID) !== APP_ID) break;
      await this.back();
    }
    // Bring the app back to the front if it was left; this keeps the signed-in user.
    let n = await this.wait('nav_home', 2000).catch(() => null);
    if (!n) {
      await this.d.execute('mobile: activateApp', { appId: APP_ID });
      n = await this.wait('nav_home', cfg.timeouts.launch);
    }
    await tapHome(n);
  }
}
