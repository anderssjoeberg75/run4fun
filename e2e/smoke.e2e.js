/**
 * End-to-end smoke test against the exported web build.
 *
 *   npx expo export --platform web --output-dir dist-web
 *   node e2e/smoke.e2e.js dist-web
 *
 * Covers: tracking with the GPS simulator, surviving tab switches, pause,
 * settings (units + theme), saving, history and editing a workout.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const root = path.resolve(process.argv[2] || 'dist-web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ttf': 'font/ttf', '.png': 'image/png', '.ico': 'image/x-icon' };

function serve() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(root, urlPath);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(root, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, () => resolve(server)));
}

(async () => {
  const server = await serve();
  const url = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
  );
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  // External map tiles/scripts are not needed for the test
  await page.route(/unpkg\.com|tile\.openstreetmap|arcgisonline/, (r) => r.abort());

  const text = (t) => page.getByText(t, { exact: true }).first();
  const clock = () => page.locator('text=/^\\d\\d:\\d\\d$/').first().textContent();
  const step = (name) => console.log(`✓ ${name}`);

  try {
    await page.goto(url);
    await text('Starta Löpning').click();
    await page.waitForTimeout(5000);
    assert.notEqual(await clock(), '00:00');
    step('tracking with GPS simulator');

    await text('Historik').click();
    await page.waitForTimeout(2000);
    await text('Spåra').click();
    assert.ok(await text('Pausa').isVisible(), 'workout should still be running after tab switch');
    step('workout survives tab switch');

    await text('Pausa').click();
    const paused = await clock();
    await page.waitForTimeout(2500);
    assert.equal(await clock(), paused);
    step('clock frozen while paused');

    await text('Inställningar').click();
    await text('Miles').click();
    await text('Ljust').click();
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('[role="tablist"]')).backgroundColor);
    assert.equal(bg, 'rgb(255, 255, 255)', 'light theme should apply');
    step('settings: miles + light theme');

    await text('Spåra').click();
    assert.ok(await text('DISTANS (MI)').isVisible());
    await text('Spara').click();
    await page.waitForTimeout(1000);
    step('workout saved, HUD in miles');

    await text('Historik').click();
    assert.ok(await text('1 sparade pass').isVisible());
    await page.getByRole('button', { name: /Löpning, / }).first().click();
    await page.getByRole('button', { name: 'Redigera pass' }).click();
    const title = page.getByLabel('Titel', { exact: true });
    await title.fill('E2E-runda');
    await text('Spara').click();
    await page.waitForTimeout(500);
    assert.ok(await page.getByText('E2E-runda').first().isVisible());
    step('edit workout title');

    assert.deepEqual(errors, [], `page errors: ${errors.join('\n')}`);
    console.log('E2E smoke test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
