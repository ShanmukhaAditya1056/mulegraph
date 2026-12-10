// Shared page-object helpers. Elements are found by data-testid (see automation/testids/web.json);
// every wait is explicit, there are no fixed sleeps.
import { By, Key, until } from 'selenium-webdriver';
import { cfg } from '../config/index.mjs';

export const tid = (id) => By.css(`[data-testid="${id}"]`);
export const tidPrefix = (prefix) => By.css(`[data-testid^="${prefix}"]`);

export class BasePage {
  constructor(driver) { this.driver = driver; }

  async open(path) { await this.driver.get(`${cfg.baseUrl}${path}`); }
  async path() { return new URL(await this.driver.getCurrentUrl()).pathname; }
  async search() { return new URL(await this.driver.getCurrentUrl()).search; }

  async waitForPath(path, timeout = cfg.timeouts.wait) {
    await this.driver.wait(async () => (await this.path()) === path, timeout, `URL path did not become ${path}`);
  }

  async el(id, timeout = cfg.timeouts.wait) {
    return this.driver.wait(until.elementLocated(tid(id)), timeout, `[data-testid="${id}"] not found`);
  }
  async visible(id, timeout = cfg.timeouts.wait) {
    const e = await this.el(id, timeout);
    await this.driver.wait(until.elementIsVisible(e), timeout, `[data-testid="${id}"] not visible`);
    return e;
  }
  async exists(id) { return (await this.driver.findElements(tid(id))).length > 0; }
  async gone(id, timeout = cfg.timeouts.wait) {
    await this.driver.wait(async () => !(await this.exists(id)), timeout, `[data-testid="${id}"] still present`);
  }
  async text(id, timeout) { return (await (await this.visible(id, timeout)).getText()).trim(); }
  async waitText(id, expectedText, timeout = cfg.timeouts.wait) {
    let last = null;
    try {
      await this.driver.wait(async () => {
        try {
          const found = await this.driver.findElements(tid(id));
          last = found.length ? (await found[0].getText()).trim() : null;
        } catch { return false; } // stale during a re-render: read again
        return last === expectedText;
      }, timeout);
    } catch { throw new Error(`[data-testid="${id}"] text was ${JSON.stringify(last)}, expected ${JSON.stringify(expectedText)}`); }
  }
  async click(id) {
    const e = await this.visible(id);
    await this.driver.wait(until.elementIsEnabled(e), cfg.timeouts.wait, `[data-testid="${id}"] stayed disabled`);
    await e.click();
  }
  async type(id, value, { clear = true } = {}) {
    const e = await this.visible(id);
    if (clear) await this.clearInput(e);
    await e.sendKeys(value);
  }
  /** React-controlled inputs ignore WebElement.clear(); select-all + delete goes through onChange. */
  async clearInput(e) {
    const mod = process.platform === 'darwin' ? Key.COMMAND : Key.CONTROL;
    await e.sendKeys(mod, 'a');
    await e.sendKeys(Key.DELETE);
  }
  async attr(id, name) { return (await this.el(id)).getAttribute(name); }
  async enabled(id) { return (await this.el(id)).isEnabled(); }
  /** data-testid values of present elements starting with prefix (row ids etc.). */
  async ids(prefix) {
    // One in-page read: element handles can go stale while React re-renders a list.
    return this.driver.executeScript((p) => [...document.querySelectorAll(`[data-testid^="${p}"]`)].map((e) => e.getAttribute('data-testid')), prefix);
  }
  async rowIds(prefix) { return (await this.ids(prefix)).map((s) => s.slice(prefix.length)); }
  /** Waits until the rows with prefix are exactly `expectedIds` (order included). */
  async waitRows(prefix, expectedIds, timeout = cfg.timeouts.wait) {
    let last = [];
    try {
      await this.driver.wait(async () => {
        last = await this.rowIds(prefix);
        return JSON.stringify(last) === JSON.stringify(expectedIds);
      }, timeout);
    } catch { throw new Error(`rows ${prefix}* were ${JSON.stringify(last)}, expected ${JSON.stringify(expectedIds)}`); }
  }
  /** Runs a function in the page (for values only the browser knows, e.g. its locale format). */
  async js(fn, ...args) { return this.driver.executeScript(fn, ...args); }
}
