// Chrome WebDriver factory. Headless in CI and by default; SELENIUM_HEADED=1 (or
// `npm run e2e:local`) shows the browser. chromedriver comes from Selenium Manager, or from
// the runner's preinstalled copy when CHROMEWEBDRIVER is set (GitHub ubuntu images), so CI
// does not need to download a driver.
import fs from 'node:fs';
import path from 'node:path';
import { Builder, logging } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';
import { cfg } from '../config/index.mjs';

export async function createDriver() {
  const options = new chrome.Options();
  if (!cfg.headed) options.addArguments('--headless=new');
  options.addArguments(
    '--window-size=1600,1000',
    '--lang=en-US',
    '--disable-dev-shm-usage',
    '--disable-search-engine-choice-screen',
    '--no-first-run',
    '--disable-features=Translate,PasswordLeakDetection',
  );
  if (process.platform === 'linux') options.addArguments('--no-sandbox');
  // Numbers and dates render with the en-US locale, so expected values are deterministic.
  options.setUserPreferences({ 'intl.accept_languages': 'en-US,en', credentials_enable_service: false, 'profile.password_manager_enabled': false });
  const prefs = new logging.Preferences();
  prefs.setLevel(logging.Type.BROWSER, logging.Level.ALL);
  options.setLoggingPrefs(prefs);

  const builder = new Builder().forBrowser('chrome').setChromeOptions(options);
  const preinstalled = process.env.CHROMEWEBDRIVER && path.join(process.env.CHROMEWEBDRIVER, process.platform === 'win32' ? 'chromedriver.exe' : 'chromedriver');
  if (preinstalled && fs.existsSync(preinstalled)) builder.setChromeService(new chrome.ServiceBuilder(preinstalled));
  const driver = await builder.build();
  await driver.manage().setTimeouts({ pageLoad: cfg.timeouts.pageLoad, script: 30_000 });
  return driver;
}

export async function browserVersion(driver) {
  const caps = await driver.getCapabilities();
  return `${caps.getBrowserName()} ${caps.getBrowserVersion()}`;
}
