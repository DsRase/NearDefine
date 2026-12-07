import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.env.SMOKE_URL || 'http://127.0.0.1:18091';
const mock = process.env.SMOKE_MOCK === '1';
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 375, height: 720 } });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGNkaGCAAyYGBmI4ABoEAIhjNExLAAAAAElFTkSuQmCC', 'base64');
const card = { front: 'Saffron front', back: 'Saffron back' };
const second = { front: 'Cache front', back: 'Cache back' };
const fixtureNames = [card.front, second.front];
const deck = [];
const runs = new Map();
let failSave = true;
let retriedId;

async function inBrowser(path, options) {
  return page.evaluate(async ({ path, options }) => {
    if (options?.fields) {
      options.body = new FormData();
      for (const [k, v] of Object.entries(options.fields)) options.body.set(k, v);
    }
    const response = await fetch(path, options);
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options });
}

if (!mock) {
  const stats = await (await page.request.get(url + '/api/stats')).json();
  assert.equal(stats.total_runs, 0, 'Use an isolated stack with no prior training history');
}
await page.route('**/api/**', async route => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  const method = request.method();
  const json = (data, status = 200) => route.fulfill({ json: data, status });

  if (path === '/api/runs' && method === 'POST' && failSave) {
    failSave = false;
    retriedId = request.postDataJSON().id;
    return json({ detail: 'Test failure' }, 503);
  }
  if (path === '/api/runs' && method === 'POST' && retriedId) {
    assert.equal(request.postDataJSON().id, retriedId, 'Retry must use the same run ID');
    retriedId = null;
  }
  if (!mock) {
    if (path === '/api/cards' && method === 'GET') {
      const response = await route.fetch();
      const cards = await response.json();
      return route.fulfill({ response, json: cards.filter(c => fixtureNames.includes(c.front)) });
    }
    return route.continue();
  }
  if (path.endsWith('/image')) {
    if (deck.some(c => c.image_url === path)) return route.fulfill({ body: png, contentType: 'image/png' });
    return json({ detail: 'Not found' }, 404);
  }
  if (path === '/api/categories' && method === 'GET') return json([]);
  if (path === '/api/cards' && method === 'GET') return json(deck);
  if (path === '/api/cards' && method === 'POST') {
    const body = request.postData() || '';
    const sample = body.includes(card.front) ? card : second;
    const id = sample.front.split(' ')[0];
    const stored = { ...sample, id, image_url: body.includes('filename="card.png"') ? `/api/cards/${id}/image` : null };
    deck.unshift(stored);
    return json(stored, 201);
  }
  if (path.startsWith('/api/cards/') && method === 'DELETE') {
    const index = deck.findIndex(c => path.endsWith('/' + c.id));
    if (index >= 0) deck.splice(index, 1);
    return route.fulfill({ status: 204 });
  }
  if (path === '/api/runs' && method === 'POST') {
    const { id, answers } = request.postDataJSON();
    const known = answers.filter(x => x.known).length;
    const summary = { total: answers.length, known, unknown: answers.length - known };
    if (!runs.has(id)) runs.set(id, summary);
    return json(runs.get(id));
  }
  if (path === '/api/stats') {
    const results = [...runs.values()];
    return json({ total_runs: results.length, above_half: results.filter(r => r.known > r.unknown).length,
      below_half: results.filter(r => r.known < r.unknown).length, at_half: results.filter(r => r.known === r.unknown).length,
      last_run: results.at(-1) || null, top_known: [], top_unknown: [] });
  }
  return route.continue();
});
try {
  const img = Buffer.from(process.env.SMOKE_PNG || png.toString('base64'), 'base64');
  await page.goto(url);
  await page.getByRole('heading', { name: 'Все карточки (0)' }).waitFor();
  const openUncategorized = async () => {
    const group = page.getByRole('button', { name: /^Без категории/ });
    if (await group.getAttribute('aria-expanded') === 'false') await group.click();
  };
  await openUncategorized();
  const collapsed = page.getByRole('button', { name: 'Статистика' });
  assert.equal(await collapsed.getAttribute('aria-expanded'), 'false');
  await collapsed.click();
  await page.getByText('Пока статистики нет.', { exact: true }).waitFor();
  const front = page.getByLabel('Лицевая сторона', { exact: true });
  assert.equal(await front.evaluate(el => getComputedStyle(el).resize), 'none');
  await front.fill(card.front);
  await page.getByLabel('Оборот', { exact: true }).fill(card.back);
  const input = page.locator('input[type=file]');
  assert.equal(await input.isVisible(), false);
  await input.setInputFiles({ name: 'card.webp', mimeType: 'image/webp', buffer: img });
  await page.getByRole('alert').getByText('Выбери PNG, JPG или JPEG не больше 5 МБ.').waitFor();
  await input.setInputFiles({ name: 'card.png', mimeType: 'image/png', buffer: img });
  await page.locator('.picker img').evaluate(el => el.decode());
  await page.getByRole('button', { name: 'Добавить карточку' }).click();
  await page.getByText('Карточка добавлена.', { exact: true }).waitFor();
  assert.equal(await page.locator('.picker img').count(), 0);
  const added = await inBrowser('/api/cards', { method: 'POST', fields: second });
  assert.equal(added.status, 201);
  await page.getByRole('button', { name: 'Обновить: Без категории' }).click();
  await page.getByText(second.front, { exact: true }).waitFor();
  const thumbnails = page.locator('.list-image');
  assert.equal(await thumbnails.count(), 2);
  assert.deepEqual(await thumbnails.evaluateAll(els => els.map(el => [el.clientWidth, el.clientHeight])), [[64, 64], [64, 64]]);
  await thumbnails.nth(1).locator('img').evaluate(el => el.decode());

  async function study(label, side, expected) {
    await page.getByRole('button', { name: label, exact: true }).click();
    const seen = [];
    for (let i = 0; i < expected.length; i++) {
      const pane = page.locator('.study-face');
      const originalLabel = side === 'front' ? 'Лицевая сторона' : 'Оборот';
      const otherLabel = side === 'front' ? 'Оборот' : 'Лицевая сторона';
      await pane.locator('small').getByText(originalLabel, { exact: true }).waitFor();
      const text = await pane.locator('.face-text').textContent();
      const hasImage = text.startsWith('Saffron');
      if (hasImage && side === 'back') await pane.locator('img').evaluate(el => el.decode());
      assert.equal(await pane.locator('img').count(), hasImage && side === 'back' ? 1 : 0);
      seen.push(text);
      if (i === 0) {
        const zone = page.locator('.tilt-zone');
        await zone.hover({ position: { x: 30, y: 30 } });
        assert.notEqual(await zone.evaluate(el => el.style.getPropertyValue('--tilt-x')), '');
        await page.locator('header').hover();
        assert.equal(await zone.evaluate(el => el.style.getPropertyValue('--tilt-x')), '');
      }
      await pane.click();
      await pane.locator('small').getByText(otherLabel, { exact: true }).waitFor();
      if (hasImage && side === 'front') await pane.locator('img').evaluate(el => el.decode());
      assert.equal(await pane.locator('img').count(), hasImage && side === 'front' ? 1 : 0);
      await pane.press('Enter');
      await pane.locator('small').getByText(originalLabel, { exact: true }).waitFor();
      await page.getByText(`Карточка ${i + 1} из ${expected.length}`, { exact: true }).waitFor();
      await page.getByRole('button', { name: i % 2 === 0 ? 'Знаю' : 'Не знаю', exact: true }).click();
    }
    assert.deepEqual(seen.sort(), expected.slice().sort());
    await page.getByRole('heading', { name: 'Тренировка завершена' }).waitFor();
    const count = page.locator('.run-counters dd');
    assert.deepEqual(await count.allTextContents(), [expected.length, Math.ceil(expected.length / 2), Math.floor(expected.length / 2)].map(String));
    const score = page.locator('.run-result .score-percent');
    assert.equal(await score.textContent(), expected.length === 2 ? '50%' : '100%');
    const retry = page.getByRole('button', { name: 'Повторить сохранение' });
    if (retriedId) await retry.click();
    await page.locator('.run-result .primary:not(:disabled)').waitFor();
    await page.getByRole('button', { name: 'К карточкам' }).click();
  }

  await study('Сначала лицевая', 'front', [card.front, second.front]);
  await study('Сначала оборот', 'back', [card.back, second.back]);
  await collapsed.click();
  await page.getByText('Ровно 50%: 2', { exact: true }).waitFor();
  assert.equal(await page.locator('.rankings').count(), 0);
  await openUncategorized();
  const list = (await inBrowser('/api/cards')).data;
  const imgPath = list.find(x => x.front === card.front).image_url;
  await page.getByRole('button', { name: 'Удалить карточку: ' + card.front }).click();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  assert.equal(await page.locator('li').getByText(card.front, { exact: true }).count(), 1);
  await page.getByRole('button', { name: 'Удалить карточку: ' + card.front }).click();
  await page.getByRole('button', { name: 'Да, удалить', exact: true }).click();
  await page.getByText('Карточка удалена.', { exact: true }).waitFor();
  assert.equal((await inBrowser(imgPath)).status, 404);
  await study('Сначала лицевая', 'front', [second.front]);
  await collapsed.click();
  await page.getByText('> 50%: 1', { exact: true }).waitFor();
  assert.equal(await page.locator('.stats .score-percent').textContent(), '100%');
  console.log(`Browser smoke passed (${mock ? 'mock API' : 'live isolated backend'}): image input and thumbnail layout, repeat flips, tilt reset, both study modes, retry, dashboard, deletion.`);
} finally { await browser.close(); }
