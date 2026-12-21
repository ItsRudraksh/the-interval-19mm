import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist');
const AUDIT_DIR = path.join(ROOT, 'audit_v5');
fs.mkdirSync(AUDIT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
};

const ORIGIN = 'https://the-interval.local';

async function attachStaticRoute(context) {
  await context.route(`${ORIGIN}/**`, async (route) => {
    const reqUrl = new URL(route.request().url());
    let relPath = decodeURIComponent(reqUrl.pathname);
    if (relPath === '/' || relPath === '') relPath = '/index.html';
    const filePath = path.join(DIST, relPath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      await route.fulfill({ status: 404, body: 'Not Found' });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const body = fs.readFileSync(filePath);
    await route.fulfill({
      status: 200,
      contentType: MIME[ext] || 'application/octet-stream',
      body,
    });
  });
}

async function runAudit() {
  const consoleErrors = [];
  const pageErrors = [];

  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium',
    args: [
      '--no-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ],
  });

  try {
    // 1. Verify strict WebGPU gate (no silent fallback)
    const gateCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await attachStaticRoute(gateCtx);
    const gatePage = await gateCtx.newPage();
    gatePage.on('pageerror', (e) => pageErrors.push(`[gate] ${e.message}`));
    gatePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[gate] ${msg.text()}`);
    });
    await gatePage.goto(`${ORIGIN}/`, { waitUntil: 'networkidle' });
    await gatePage.waitForTimeout(600);
    const gateText = await gatePage.textContent('body');
    if (!gateText || !gateText.includes('WebGPU Required')) {
      throw new Error('Expected strict UnsupportedWebGPU gate when WebGPU is absent!');
    }
    await gateCtx.close();
    console.log('[PASS] Strict WebGPU requirement gate verified.');

    // 2. Full 1920x1080 v5 Cold Open + 9-Beat Single-Channel Composition Audit
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await attachStaticRoute(ctx);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(`${ORIGIN}/?audit=sw`, { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => {
        const el = document.querySelector('.loading-veil');
        return el && el.classList.contains('loading-veil--done');
      },
      { timeout: 30000 },
    );
    await page.waitForTimeout(1200);

    // Assert ZERO <article> card boxes exist
    const articleCount = await page.locator('article').count();
    if (articleCount !== 0) {
      throw new Error(`Expected 0 <article> card elements, found ${articleCount}!`);
    }
    console.log('[PASS] Zero <article> card boxes in DOM.');

    // Capture Cold Open states: 19mm spark (0.28) + swirling particle coalescence (0.58)
    await page.evaluate(() => window.__setIntroProgress?.(0.28));
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(AUDIT_DIR, '00a_cold_open_spark.png'), timeout: 60000 });
    console.log('Captured 00a_cold_open_spark.png');

    await page.evaluate(() => window.__setIntroProgress?.(0.58));
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(AUDIT_DIR, '00b_cold_open_coalesce.png'), timeout: 60000 });
    console.log('Captured 00b_cold_open_coalesce.png');

    await page.evaluate(() => window.__setIntroProgress?.(1.0));
    await page.waitForTimeout(800);

    const maxScroll = await page.evaluate(
      () => Math.max(1, document.documentElement.scrollHeight - window.innerHeight),
    );
    console.log(`Document scroll range: ${maxScroll}px`);

    const checkpoints = [
      { p: 0.0, name: '01_act1_19mm_seam' },
      { p: 0.167, name: '02_act1_by_subtraction' },
      { p: 0.278, name: '03_act1_the_chiasm' },
      { p: 0.389, name: '04_act2_crimson_shroud' },
      { p: 0.500, name: '05_act2_mute_plaster' },
      { p: 0.611, name: '06_act2_borrowed_spark' },
      { p: 0.722, name: '07_act3_unclosed_seam' },
      { p: 0.833, name: '08_act3_return_to_stone' },
      { p: 0.985, name: '09_act3_coda_open_gap' },
    ];

    for (let i = 0; i < checkpoints.length; i++) {
      const cp = checkpoints[i];
      await page.evaluate((y) => window.scrollTo(0, y), Math.round(cp.p * maxScroll));
      await page.waitForTimeout(950);

      const laneTop = await page.evaluate((idx) => {
        const layer = document.querySelector(`[data-chapter-layer="${idx}"]`);
        const lane = layer?.querySelector('.editorial-lane');
        return lane ? Math.round(lane.getBoundingClientRect().top) : 1080;
      }, i);
      console.log(`Captured ${cp.name}.png (scroll ${(cp.p * 100).toFixed(1)}%, editorial lane top: ${laneTop}px)`);
      await page.screenshot({ path: path.join(AUDIT_DIR, `${cp.name}.png`), timeout: 60000 });
    }

    // Test Coda Lens Switcher (04 Reliquary) + Debug HUD toggle ('D')
    await page.click('button:has-text("04 Reliquary")');
    await page.keyboard.press('d');
    await page.waitForTimeout(950);
    await page.screenshot({ path: path.join(AUDIT_DIR, '10_coda_reliquary_debug.png'), timeout: 60000 });
    console.log('Captured 10_coda_reliquary_debug.png');

    await ctx.close();

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      console.error('CONSOLE ERRORS:', consoleErrors);
      console.error('PAGE ERRORS:', pageErrors);
      process.exitCode = 1;
    } else {
      console.log('[PASS] Zero console errors and zero page errors across all v5 checkpoints.');
    }
  } finally {
    await browser.close();
  }
}

runAudit().catch((err) => {
  console.error('Audit failed:', err);
  process.exit(1);
});
