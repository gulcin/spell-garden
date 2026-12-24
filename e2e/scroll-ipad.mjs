/**
 * iPad scroll: tall screens move with a wheel and a finger.
 * A spell on the mat still fits, and the page itself does not move.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

function chromePath() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  for (const candidate of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium']) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('Chrome was not found.');
}

const base = process.env.SANITY_URL ?? 'http://127.0.0.1:43123/';
const shotDir = process.env.SCROLL_SHOTS ?? '/opt/cursor/artifacts/screenshots';
mkdirSync(shotDir, { recursive: true });

const VIEWPORTS = [
  { name: 'ipad11-portrait', width: 834, height: 1194, mobile: true },
  { name: 'ipad11-landscape', width: 1194, height: 834, mobile: true },
  { name: 'ipad-safari-landscape', width: 1180, height: 720, mobile: true, standalone: true },
  { name: 'iphone', width: 390, height: 844, mobile: true },
  { name: 'desktop', width: 1280, height: 800, mobile: false },
];

const failures = [];

function fail(item, detail) {
  failures.push(`${item}: ${detail}`);
  console.log(`FAIL ${item} — ${detail}`);
}

function pass(item, detail = '') {
  console.log(`PASS ${item}${detail ? ` — ${detail}` : ''}`);
}

const browser = await chromium.launch({
  executablePath: chromePath(),
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

async function seed(page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'prague.wizard-math.progress.v1',
      JSON.stringify({
        format: 'prague.wizard-math.progress.v1',
        taxonomy: 'marble-skill-taxonomy-v1',
        learnerName: 'Aida',
        placement: { done: true, correct: 4, asked: 5, frontierAge: 8, completedAt: 1 },
        topics: {},
        sessions: [],
        seenTemplates: ['base-ten'],
        rewards: [],
        crystals: 12,
        purse: { pink: 1, yellow: 0, blue: 0, gold: 0 },
        wardrobe: { owned: [], equipped: {} },
        visitedPlaces: ['crystal-shop'],
        storyOffers: ['lantern-grove', 'crystal-shop', 'colouring-nook', 'witch-house', 'pet-shop'],
        storiesHeard: [],
        storyFavourites: [],
        adventures: [],
        talks: [],
        quests: [],
        pets: { owned: [], companionId: null, home: [], seen: [] },
        updatedAt: 1,
      }),
    );
    localStorage.setItem('spell-garden.seenVersion', '1.4.4');
  });
}

async function swipe(page, x, y, distance) {
  const session = await page.context().newCDPSession(page);
  const steps = 8;
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  for (let step = 1; step <= steps; step += 1) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: Math.round(y + (distance * step) / steps), id: 1 }],
    });
    await page.waitForTimeout(16);
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

async function scrollMetrics(page, selector) {
  return page.locator(selector).first().evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      top: el.scrollTop,
      height: el.scrollHeight,
      client: el.clientHeight,
      overflow: style.overflowY,
      touch: style.touchAction,
    };
  });
}

async function wheel(page, selector, delta = 480) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`no box ${selector}`);
  const x = box.x + Math.min(box.width / 2, 180);
  const y = box.y + Math.min(box.height / 2, 220);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, delta);
  await page.waitForTimeout(60);
  return { x, y };
}

async function openJournal(page) {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="start"]').waitFor();
  await page.locator('[data-testid="parent-link"]').click();
  await page.locator('[data-testid="gate-answer"]').fill('83');
  await page.locator('[data-testid="gate-submit"]').click();
  await page.locator('[data-testid="reset-all"]').waitFor({ state: 'attached' });
}

for (const viewport of VIEWPORTS) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: viewport.mobile,
    userAgent: viewport.mobile
      ? 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
      : undefined,
  });
  const page = await context.newPage();
  if (viewport.standalone) {
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }] });
    await session.detach();
  }
  await seed(page);
  page.setDefaultTimeout(15000);

  try {
    await openJournal(page);
    const before = await scrollMetrics(page, '.journal');
    if (before.height <= before.client + 8) fail(`${viewport.name} journal overflow`, JSON.stringify(before));
    else if (before.overflow !== 'auto' && before.overflow !== 'scroll') fail(`${viewport.name} journal overflow`, before.overflow);
    else {
      const point = await wheel(page, '.journal');
      const afterWheel = await scrollMetrics(page, '.journal');
      if (afterWheel.top <= before.top + 20) fail(`${viewport.name} journal wheel`, `top ${before.top} -> ${afterWheel.top}`);
      else pass(`${viewport.name} journal wheel`, `${before.top} -> ${afterWheel.top}`);
      await page.locator('.journal').evaluate((el) => {
        el.scrollTop = 0;
      });
      await swipe(page, point.x, point.y + 40, -280);
      await page.waitForTimeout(80);
      const afterTouch = await scrollMetrics(page, '.journal');
      if (afterTouch.top <= 20) fail(`${viewport.name} journal touch`, `top ${afterTouch.top}`);
      else pass(`${viewport.name} journal touch`, `top ${afterTouch.top}`);
      const resetVisible = await page.locator('[data-testid="reset-all"]').evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
        const rect = el.getBoundingClientRect();
        return rect.top >= -2 && rect.bottom <= window.innerHeight + 2;
      });
      if (!resetVisible) fail(`${viewport.name} journal reach reset`, 'still outside the screen');
      else pass(`${viewport.name} journal reach reset`);
      if (viewport.name === 'ipad11-portrait' || viewport.name === 'ipad11-landscape') {
        await page.screenshot({ path: `${shotDir}/after-${viewport.name}-journal.png` });
      }
      const pageScroll = await page.evaluate(() => ({
        top: document.scrollingElement?.scrollTop ?? 0,
        body: getComputedStyle(document.body).overflowY,
      }));
      if (pageScroll.top !== 0) fail(`${viewport.name} page scroll`, String(pageScroll.top));
      else if (pageScroll.body !== 'clip' && pageScroll.body !== 'hidden') fail(`${viewport.name} body overflow`, pageScroll.body);
      else pass(`${viewport.name} page stays still`, pageScroll.body);
    }

    await page.locator('[data-testid="whats-new"]').click();
    await page.locator('[data-testid="whats-new-screen"]').waitFor();
    const newsBefore = await scrollMetrics(page, '.whats-new');
    if (newsBefore.height <= newsBefore.client + 8) fail(`${viewport.name} whats-new overflow`, JSON.stringify(newsBefore));
    else {
      await wheel(page, '.whats-new', 360);
      const newsAfter = await scrollMetrics(page, '.whats-new');
      if (newsAfter.top <= 20) fail(`${viewport.name} whats-new wheel`, `top ${newsAfter.top}`);
      else pass(`${viewport.name} whats-new wheel`, `top ${newsAfter.top}`);
    }

    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="map-colour"]').click();
    await page.locator('[data-testid="colour-sheets"]').waitFor();
    const sheetsBefore = await scrollMetrics(page, '[data-testid="colour-sheets"]');
    if (sheetsBefore.height <= sheetsBefore.client + 8) fail(`${viewport.name} colour overflow`, JSON.stringify(sheetsBefore));
    else {
      const point = await wheel(page, '[data-testid="colour-sheets"]', 520);
      const sheetsAfter = await scrollMetrics(page, '[data-testid="colour-sheets"]');
      if (sheetsAfter.top <= 20) fail(`${viewport.name} colour wheel`, `top ${sheetsAfter.top}`);
      else pass(`${viewport.name} colour wheel`, `top ${sheetsAfter.top}`);
      await page.locator('[data-testid="colour-sheets"]').evaluate((el) => {
        el.scrollTop = 0;
      });
      await swipe(page, point.x, Math.min(point.y + 30, viewport.height - 80), -260);
      await page.waitForTimeout(80);
      const touched = await scrollMetrics(page, '[data-testid="colour-sheets"]');
      if (touched.top <= 20) fail(`${viewport.name} colour touch`, `top ${touched.top}`);
      else pass(`${viewport.name} colour touch`, `top ${touched.top}`);
      const blank = await page.locator('[data-testid="sheet-blank-5"]').evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
        const rect = el.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= window.innerHeight + 1;
      });
      if (!blank) fail(`${viewport.name} colour blank page`, 'fifth blank page stays off screen');
      else pass(`${viewport.name} colour blank page`);
      if (viewport.name === 'ipad11-portrait' || viewport.name === 'ipad11-landscape') {
        await page.screenshot({ path: `${shotDir}/after-${viewport.name}-colouring.png` });
      }
    }

    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="story-shelf-link"]').click();
    await page.locator('[data-testid="story-shelf"]').waitFor();
    const shelf = await scrollMetrics(page, '[data-testid="story-shelf"]');
    if (shelf.height > shelf.client + 8) {
      await wheel(page, '[data-testid="story-shelf"]', 300);
      const shelfAfter = await scrollMetrics(page, '[data-testid="story-shelf"]');
      if (shelfAfter.top <= 20) fail(`${viewport.name} story shelf`, `top ${shelfAfter.top}`);
      else pass(`${viewport.name} story shelf`, `top ${shelfAfter.top}`);
    } else pass(`${viewport.name} story shelf fits`);

    await page.locator('[data-testid="shelf-book-lantern-grove"]').click();
    await page.locator('[data-testid="story-page"]').waitFor();
    const words = await scrollMetrics(page, '.story-words');
    if (words.overflow !== 'auto' && words.overflow !== 'scroll') fail(`${viewport.name} story words`, words.overflow);
    else if (words.height > words.client + 8) {
      await wheel(page, '.story-words', 200);
      const wordsAfter = await scrollMetrics(page, '.story-words');
      if (wordsAfter.top <= 10) fail(`${viewport.name} story words wheel`, `top ${wordsAfter.top}`);
      else pass(`${viewport.name} story words wheel`, `top ${wordsAfter.top}`);
    } else pass(`${viewport.name} story words fit`, words.overflow);

    await page.goto(`${base}?practice=mt_x8TshvbbQT`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="activity"]').waitFor();
    const skip = page.locator('[data-testid="skip-demo"]');
    if (await skip.isVisible().catch(() => false)) await skip.click();
    await page.locator('[data-testid="board"]').waitFor();
    const activity = await page.evaluate(() => {
      const problems = [];
      const scrolling = document.scrollingElement;
      if (scrolling && scrolling.scrollTop !== 0) problems.push('page moved');
      for (const node of document.querySelectorAll('.board, .play, .quest')) {
        if (node.scrollHeight > node.clientHeight + 2) problems.push(`${node.className} ${node.scrollHeight}>${node.clientHeight}`);
      }
      const piece = document.querySelector('[data-testid^="piece:"]');
      if (piece) {
        const rect = piece.getBoundingClientRect();
        if (rect.bottom > window.innerHeight + 1 || rect.top < 0) problems.push('piece offscreen');
      }
      return problems;
    });
    const boardBox = await page.locator('[data-testid="board"]').boundingBox();
    if (boardBox) {
      await page.mouse.move(boardBox.x + boardBox.width / 2, boardBox.y + boardBox.height / 2);
      await page.mouse.wheel(0, 400);
      await swipe(page, boardBox.x + 40, boardBox.y + boardBox.height / 2, -200);
    }
    const still = await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0);
    if (activity.length || still !== 0) fail(`${viewport.name} activity stays`, [...activity, `scroll ${still}`].join('; '));
    else pass(`${viewport.name} activity stays`);
    if (viewport.name === 'ipad11-landscape') {
      await page.screenshot({ path: `${shotDir}/after-ipad11-landscape-activity.png` });
    }

    if (viewport.name === 'iphone') {
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="about-link"]').click();
      await page.locator('.about').waitFor();
      const about = await scrollMetrics(page, '.about');
      if (about.height > about.client + 8) {
        await wheel(page, '.about', 240);
        const aboutAfter = await scrollMetrics(page, '.about');
        if (aboutAfter.top <= 10) fail('iphone about', `top ${aboutAfter.top}`);
        else pass('iphone about', `top ${aboutAfter.top}`);
      } else pass('iphone about fits');
    }
  } catch (error) {
    fail(viewport.name, error instanceof Error ? error.message : String(error));
  }
  await context.close();
}

await browser.close();
if (failures.length) {
  console.error(`\n${failures.length} scroll check(s) failed`);
  process.exit(1);
}
console.log('\nAll iPad scroll checks passed');
