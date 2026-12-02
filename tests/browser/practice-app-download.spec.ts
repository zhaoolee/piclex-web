import {expect, test} from '@playwright/test';
import path from 'node:path';
import {isolatePracticeAudio} from './helpers/silent-practice';

test('the App Store QR can open, move, and close in narrow practice', async ({page}, info) => {
  await isolatePracticeAudio(page);

  await page.setViewportSize({width: 390, height: 668});
  await page.goto('/piclex-web/#/decks');
  await expect(page.getByRole('button', {name: '导入自己的卡组'})).toBeEnabled();
  await page.getByLabel('选择照片卡组文件').setInputFiles(path.resolve('tests/fixtures/demo/decks/cafe.piclexdeck'));

  const panel = page.getByRole('complementary', {name: '下载 iPhone App'});
  const header = panel.getByRole('button');
  const link = panel.getByRole('link');
  const activate = (button: typeof header) => info.project.use.hasTouch ? button.tap() : button.click();
  const practice = page.getByRole('main', {name: '学习'});
  // Let the app finish measuring the photograph and decode the scene before taking
  // the layout baseline, otherwise a late measurement is mistaken for a shift.
  const photoHeight = () => practice.evaluate(root => root.style.getPropertyValue('--photo-height'));
  await expect.poll(photoHeight).toMatch(/^\d+px$/);
  let previousHeight: string | undefined;
  await expect.poll(async () => {
    const current = await photoHeight();
    const settled = current === previousHeight;
    previousHeight = current;
    return settled;
  }).toBe(true);
  await expect.poll(() => practice.locator('.photo-browse .focus-image').evaluate(
    (image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  const notice = page.getByRole('button', {name: '关闭提示', exact: true});
  if (await notice.isVisible()) await notice.click();
  const originalLayout = await practice.locator('.native-header, .photo-browse, .virtual-keyboard')
    .evaluateAll(elements => elements.map(element => element.getBoundingClientRect().toJSON()));
  await expect(header).toHaveAccessibleName('iPhone App 二维码');
  await expect(header).toHaveAttribute('aria-expanded', 'false');
  await expect(link).toBeHidden();
  await activate(header);
  expect(await practice.locator('.native-header, .photo-browse, .virtual-keyboard')
    .evaluateAll(elements => elements.map(element => element.getBoundingClientRect().toJSON()))).toEqual(originalLayout);
  expect((await panel.boundingBox())!.y).toBeLessThanOrEqual(16);
  const toggle = (await header.boundingBox())!;
  expect(await page.evaluate(({x, y}) => {
    const hit = document.elementFromPoint(x, y);
    const button = document.querySelector('.practice-app-download > button');
    return !!hit && !!button && (hit === button || button.contains(hit));
  }, {x: toggle.x + toggle.width / 2, y: toggle.y + toggle.height / 2})).toBe(true);
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', 'https://apps.apple.com/cn/app/id6808490052');
  await expect.poll(() => panel.locator('img').evaluate((image: HTMLImageElement) =>
    image.complete && image.naturalWidth > 0)).toBe(true);
  await page.screenshot({path: info.outputPath('narrow-top-qr.png'), fullPage: true, scale: 'css'});

  const start = (await header.boundingBox())!;
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 160, y + 120, {steps: 8});
  await page.mouse.up();
  await expect(link).toBeVisible();
  const moved = (await header.boundingBox())!;
  expect(moved.x).toBeGreaterThan(start.x + 100);
  expect(moved.y).toBeGreaterThan(start.y + 80);

  await page.reload();
  await expect(link).toBeVisible();
  const restored = (await header.boundingBox())!;
  expect(restored.x).toBeCloseTo(moved.x, 0);
  expect(restored.y).toBeCloseTo(moved.y, 0);

  await page.setViewportSize({width: 844, height: 390});
  await expect.poll(async () => {
    const resized = await panel.boundingBox();
    return !!resized && resized.x >= 0 && resized.y >= 0 &&
      resized.x + resized.width <= 844 && resized.y + resized.height <= 390;
  }).toBe(true);
  await activate(header);
  await expect(link).toBeHidden();
  await expect(header).toHaveAccessibleName('iPhone App 二维码');
  const keyboard = page.getByRole('region', {name: '虚拟键盘'});
  await expect(keyboard).toBeVisible();
  await expect.poll(() => practice.evaluate(root => {
    const header = root.querySelector('.native-header')!.getBoundingClientRect();
    const tabs = root.querySelector('.module-tabs')!.getBoundingClientRect();
    const prompt = root.querySelector('.native-body')!.getBoundingClientRect();
    const keys = root.querySelector('.virtual-keyboard')!.getBoundingClientRect();
    return header.bottom <= tabs.top && tabs.bottom <= prompt.top && prompt.bottom <= keys.top && prompt.height >= 28;
  })).toBe(true);

  await page.setViewportSize({width: 840, height: 480});
  await expect(header).toHaveAccessibleName('iPhone App');
  await expect(link).toBeVisible();
  await page.setViewportSize({width: 839, height: 480});
  await expect(header).toHaveAttribute('aria-expanded', 'false');
  await expect(link).toBeHidden();
});
