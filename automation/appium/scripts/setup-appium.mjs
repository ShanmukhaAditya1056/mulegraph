#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const suiteDir = fileURLToPath(new URL('../', import.meta.url));
const appium = path.join(suiteDir, 'node_modules', 'appium', 'index.js');
const driver = 'uiautomator2';
const version = '10.8.0';
const env = { ...process.env, APPIUM_HOME: path.join(suiteDir, '.appium') };

function run(args, stdio = 'inherit') {
  const result = spawnSync(process.execPath, [appium, 'driver', ...args], {
    cwd: suiteDir, env, encoding: 'utf8', stdio,
  });
  if (result.status !== 0) {
    if (result.stderr || result.error) console.error(result.stderr || result.error.message);
    process.exit(result.status || 1);
  }
  return result.stdout;
}

const installed = JSON.parse(run(['list', '--installed', '--json'], 'pipe'))[driver];
if (installed?.version !== version) {
  if (installed) run(['uninstall', driver]);
  run(['install', `${driver}@${version}`]);
}
console.log(`Appium ${driver} ${version} is installed in ${env.APPIUM_HOME}`);
