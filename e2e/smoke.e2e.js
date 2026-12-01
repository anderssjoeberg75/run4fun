/**
 * End-to-end smoke test against the exported web build.
 *
 *   npx expo export --platform web --output-dir dist-web
 *   node e2e/smoke.e2e.js dist-web
 *
 * Covers: tracking with the GPS simulator, surviving tab switches, pause,
 * settings (units + theme), saving, history, editing a workout and a treadmill run
 * (distance from steps × stride length).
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

    await page.getByRole('button', { name: 'Stäng' }).click();
    await text('Spåra').click();
    await page.getByRole('radio', { name: 'Löpband' }).click();
    await text('Starta Löpning').click();
    await page.waitForTimeout(5000);
    const stepsText = await page.locator('text=/^[\\d\\s]+ steg$/').first().textContent();
    assert.ok(parseInt(stepsText, 10) > 0, `treadmill should count steps, got "${stepsText}"`);
    assert.notEqual(await page.getByText('DISTANS (MI)').locator('xpath=..').textContent(), 'DISTANS (MI)0.00');
    step('treadmill counts steps and distance without GPS');

    await text('Avsluta').click();
    await page.waitForTimeout(1000);
    await text('Historik').click();
    assert.ok(await text('2 sparade pass').isVisible());
    await page.getByRole('button', { name: /löpband/i }).first().click();
    assert.ok(await text('Steg').isVisible(), 'step count tile');
    assert.ok(await text('Steglängd').isVisible(), 'stride length tile');
    assert.ok(await page.getByText(/distansen är beräknad från steg/).isVisible());
    await page.getByRole('button', { name: 'Redigera pass' }).click();
    await page.getByLabel('Distans i mi').fill('3,1');
    await text('Spara').click();
    await page.waitForTimeout(500);
    assert.ok(await text('3.10 mi').isVisible(), 'corrected distance');
    assert.ok(await page.getByText(/rättad i efterhand/).isVisible());
    step('treadmill workout: steps, stride and corrected distance');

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
