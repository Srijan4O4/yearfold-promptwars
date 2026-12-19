import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { Gemini } from '../server/gemini.ts';
import { makeServer } from '../server/index.ts';
import { Workflow } from '../server/workflow.ts';

const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const server = makeServer(new Workflow(new Gemini('')));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
const failures = [];

async function audit(page, label) {
  const issues = await page.evaluate(async () => {
    const results = await window.axe.run({ runOnly: {
      type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
    } });
    return results.violations.map(issue => [issue.id, issue.nodes[0].target, issue.nodes[0].failureSummary]);
  });
  if (issues.length) failures.push({ label, issues });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (overflow > 0) failures.push({ label, overflow });
}

try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true,
    downloadsPath: resolve('node_modules/.yearfold-downloads'),
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => failures.push(error.message));
  await page.addInitScript({ path: axe });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.getByRole('heading', { name: 'What stands out' }).waitFor();
  for (const width of [1280, 861, 621, 401, 320]) {
    await page.setViewportSize({ width, height: 850 });
    for (const route of ['overview', 'sources', 'insights', 'ask', 'plan', 'story']) {
      await page.locator('[data-page="' + route + '"]').press('Enter');
      await page.locator('[aria-current="page"][data-page="' + route + '"]').waitFor();
      await audit(page, route + ' at ' + width);
      if (route === 'overview') {
        await page.locator('.month-table summary').press('Enter');
        await page.locator('.month-table tbody tr').last().waitFor();
        assert.equal(await page.locator('.month-table tbody tr').count(), 12);
        await audit(page, 'Monthly table at ' + width);
      }
    }
  }
  await page.locator('[data-page="sources"]').press('Enter');
  await page.locator('.skip-link').press('Enter');
  assert.ok(page.url().endsWith('#sources'));
  assert.ok(await page.locator('main').evaluate(main => document.activeElement === main));
  await page.getByRole('button', { name: 'Add sources' }).first().press('Enter');
  await audit(page, 'Import dialog');
  await page.getByLabel('Or paste notes').fill([
    '2026-03-01: Late support shift. Energy: 1',
    '2026-03-02: Second late shift. Energy: 2',
    '2026-04-02: Added backup rotation. Energy: 4 #turning_point',
    '2026-04-03: Protected a morning. Energy: 5',
    '2026-04-04: [private] Cedar Lake <img src=x onerror="alert(1)">',
  ].join('\n'));
  const release = Promise.withResolvers();
  await page.route('**/api/review', async route => {
    await release.promise;
    await route.continue();
  }, { times: 1 });
  await page.getByRole('button', { name: 'Import sources' }).press('Enter');
  await page.getByText(/5 records imported/).waitFor();
  const search = page.getByRole('searchbox', { name: 'Search records' });
  await search.fill('Cedar Lake');
  assert.match(await page.locator('.record-link').innerText(), /<img src=x/);
  assert.equal(await page.locator('.record-link img').count(), 0);
  const previousStatus = await page.locator('#engine .engine-dot').elementHandle();
  release.resolve();
  await previousStatus.waitForElementState('hidden');
  assert.ok(await search.evaluate(input => document.activeElement === input && input.value === 'Cedar Lake'));
  await page.locator('[data-page="insights"]').press('Enter');
  const cite = page.locator('.citation').first();
  await cite.press('Enter');
  await page.locator('#evidence-dialog').waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await cite.evaluate(button => button === document.activeElement));
  await page.getByRole('button', { name: 'Challenge finding' }).first().press('Enter');
  await page.locator('#revision').fill('Check whether shift length mattered.');
  await page.getByRole('button', { name: 'Apply refinement' }).press('Enter');
  await page.getByText(/Refinement saved/).waitFor();
  await page.locator('[data-page="plan"]').press('Enter');
  await page.getByText(/shift length mattered/).waitFor();
  await page.locator('[data-page="ask"]').press('Enter');
  await page.locator('.ask-form textarea').fill('Which months drained me most?');
  await page.locator('.ask-form textarea').press('Control+Enter');
  await page.getByText(/March averaged/).waitFor();
  await audit(page, 'Answer');
  await page.locator('[data-page="story"]').press('Enter');
  await page.getByRole('button', { name: 'Build story preview' }).press('Enter');
  await page.getByText('Privacy check passed').waitFor();
  await audit(page, 'Story');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).press('Enter');
  const stream = await (await pending).createReadStream();
  let story = '';
  for await (const chunk of stream) story += chunk;
  assert.ok(story.trim());
  assert.doesNotMatch(story, /Cedar Lake|shift length mattered/i);
  await page.locator('#terms').fill('support');
  assert.ok(await page.getByRole('button', { name: 'Download' }).isDisabled());
  for (const failure of failures) console.error(JSON.stringify(failure));
  assert.equal(failures.length, 0);
  console.log('Keyboard workflow, privacy export, reflow and axe checks passed.');
} finally {
  await browser?.close();
  server.close();
}
