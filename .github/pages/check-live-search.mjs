import assert from 'node:assert/strict';
import { appendFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const origin = 'https://ditronix.github.io';
const checks = [
  { name: 'Documentation', path: '/', result: '#documentation-results a' },
  { name: 'Files and Code Folders', path: '/repositories', result: '.ditronix-doc-results__resources a' },
];
const browser = await chromium.launch({ channel: 'chrome' });
const outcomes = [];

try {
  for (const { name, path, result } of checks) {
    const context = await browser.newContext();
    let analyticsRequests = 0;
    await context.route(/https:\/\/[^/]*(?:google-analytics\.com|googletagmanager\.com)\//, async (route) => {
      analyticsRequests++;
      await route.abort();
    });
    const page = await context.newPage();
    const started = performance.now();
    try {
      const loaded = await page.goto(origin + path, { waitUntil: 'domcontentloaded', timeout: 20000 });
      assert(loaded?.ok(), 'Page did not load successfully');
      const input = page.locator('.site-search-panel input[type=search]');
      const searchStarted = performance.now();
      await input.fill('EPEM');
      const link = page.locator(result).first();
      await link.waitFor({ state: 'attached', timeout: 15000 });
      if (!(await link.isVisible())) {
        const group = link.locator('xpath=ancestor::details[1]');
        if (await group.count()) await group.locator(':scope > summary').click();
      }
      await link.waitFor({ state: 'visible', timeout: 5000 });
      const searchMs = Math.round(performance.now() - searchStarted);
      const href = await link.evaluate((element) => element.href);
      const destination = new URL(href);
      assert(['https://ditronix.github.io', 'https://github.com', 'https://raw.githubusercontent.com'].includes(destination.origin),
        'Search returned an unexpected destination');
      const checked = await context.request.get(href, { timeout: 15000 });
      assert(checked.ok(), 'First result returned HTTP ' + checked.status());
      assert.equal(analyticsRequests, 0, 'The page attempted to load Google Analytics without opt-in');
      outcomes.push([name, 'Pass', searchMs + ' ms', Math.round(performance.now() - started) + ' ms']);
    } catch (error) {
      outcomes.push([name, 'Fail', '—', '—']);
      console.error(name + ': ' + error.message);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

const summary = [
  '## Documentation health check',
  '',
  '| Page | Result | Search to first result | Total check |',
  '| --- | --- | ---: | ---: |',
  ...outcomes.map((row) => '| ' + row.join(' | ') + ' |'),
  '',
  'Test search used EPEM in a fresh browser with analytics off.',
  '',
].join('\n');
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
if (outcomes.some(([, result]) => result === 'Fail')) process.exitCode = 1;
