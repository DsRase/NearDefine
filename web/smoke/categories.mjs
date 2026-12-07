import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.env.SMOKE_URL || 'http://127.0.0.1:17991';
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 375, height: 720 } });
const ielts = { id: 'one', front: 'Academic [ˌækəˈdemɪk]', back: 'Related to education', category: 'ielts' };
const basic = { id: 'two', front: 'Walk', back: 'Move on foot', category: 'basic' };
const custom = { id: 'three', front: 'Mine', back: 'Personal card', category: null };
let deck = [ielts, basic, custom];
let groups = [{ id: 'ielts', name: 'IELTS' }, { id: 'basic', name: 'Базовые слова' }];
let saved;
try {
  await page.route('**/api/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (path === '/api/cards' && method === 'GET') return route.fulfill({ json: deck });
    if (path === '/api/cards' && method === 'POST') {
      const body = request.postData();
      assert.match(body, /name="category"\r\n\r\npractice/);
      const card = { id: 'four', front: 'New word', back: 'New meaning', category: 'practice' };
      deck = [card, ...deck];
      return route.fulfill({ status: 201, json: card });
    }
    if (path === '/api/categories' && method === 'GET') return route.fulfill({ json: groups });
    if (path === '/api/categories' && method === 'POST') {
      const { name, card_ids } = request.postDataJSON();
      const id = name.toLowerCase();
      const group = { id, name };
      groups = [...groups, group];
      deck = deck.map(card => card_ids.includes(card.id) ? { ...card, category: id } : card);
      return route.fulfill({ status: 201, json: group });
    }
    if (path.startsWith('/api/categories/') && method === 'DELETE') {
      const id = path.split('/').at(-1);
      groups = groups.filter(group => group.id !== id);
      deck = deck.map(card => card.category === id ? { ...card, category: null } : card);
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/stats') return route.fulfill({
      json: { last_run: null, total_runs: 0, top_known: [], top_unknown: [] }
    });
    if (path === '/api/runs') {
      saved = request.postDataJSON().answers;
      return route.fulfill({ json: { total: saved.length, known: saved.length, unknown: 0 } });
    }
    return route.continue();
  });
  await page.goto(url);
  const studyCategory = page.getByLabel('Категория', { exact: true });
  const newCardCategory = page.getByLabel('Категория новой карточки');
  await page.getByRole('heading', { name: 'Все карточки (3)' }).waitFor();
  assert.equal(await studyCategory.inputValue(), 'all');
  assert.equal(await newCardCategory.inputValue(), 'uncategorized');
  const uncategorized = page.getByRole('button', { name: /^Без категории/ });
  const ieltsGroup = page.getByRole('button', { name: /^IELTS/ });
  assert.equal(await uncategorized.getAttribute('aria-expanded'), 'false');
  assert.equal(await ieltsGroup.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.getByRole('button', { name: 'Удалить категорию: Без категории' }).count(), 0);

  const search = page.getByRole('searchbox', { name: 'Поиск по карточкам' });
  await search.fill('academic');
  assert.equal(await ieltsGroup.getAttribute('aria-expanded'), 'true');
  await page.getByText(ielts.front, { exact: true }).waitFor();
  await search.fill('education');
  assert.equal(await ieltsGroup.getAttribute('aria-expanded'), 'false');
  await search.fill('');
  assert.equal(await ieltsGroup.getAttribute('aria-expanded'), 'false');

  await studyCategory.selectOption('ielts');
  assert.equal(await newCardCategory.inputValue(), 'uncategorized');
  const catalog = page.getByRole('region', { name: 'Каталог карточек' });
  assert.equal(await catalog.getByRole('heading', { name: 'Все карточки (3)' }).count(), 1);
  const start = page.getByRole('button', { name: 'Сначала лицевая', exact: true });
  const fresh = { id: 'fresh', front: 'Analyze', back: 'Examine carefully', category: 'ielts' };
  deck = [...deck, fresh];
  await start.click();
  await page.getByText('Карточка 1 из 2').waitFor();
  const known = page.getByRole('button', { name: 'Знаю', exact: true });
  await known.click();
  await page.getByText('Карточка 2 из 2').waitFor();
  await known.click();
  await page.getByRole('heading', { name: 'Тренировка завершена' }).waitFor();
  await page.getByRole('button', { name: 'К карточкам' }).click();
  assert.deepEqual(saved.map(answer => answer.card_id).sort(), ['fresh', 'one']);
  assert.equal(await studyCategory.inputValue(), 'ielts');

  await page.getByRole('button', { name: 'Добавить категорию' }).click();
  const modal = page.getByRole('dialog', { name: 'Новая категория' });
  const modalSearch = modal.getByRole('searchbox');
  await modal.getByLabel('Название категории').fill('Practice');
  await modal.getByRole('checkbox', { name: 'Academic', exact: true }).check();
  await modal.getByRole('checkbox', { name: 'Mine', exact: true }).check();
  await modal.getByRole('checkbox', { name: 'Только выбранные' }).check();
  assert.equal(await modal.getByRole('checkbox', { name: 'Walk', exact: true }).count(), 0);
  await modalSearch.fill('mine');
  assert.equal(await modal.getByRole('checkbox', { name: 'Academic', exact: true }).count(), 0);
  assert.equal(await modal.getByRole('checkbox', { name: 'Mine', exact: true }).isChecked(), true);
  await modalSearch.press('Enter');
  assert.equal(await modal.isVisible(), true);
  await modal.getByRole('button', { name: 'Создать категорию' }).click();
  await modal.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Practice (2)' }).waitFor();

  await newCardCategory.selectOption('practice');
  await page.getByLabel('Лицевая сторона', { exact: true }).fill('New word');
  await page.getByLabel('Оборот', { exact: true }).fill('New meaning');
  await page.getByRole('button', { name: 'Добавить карточку' }).click();
  await page.getByRole('button', { name: 'Practice (3)' }).waitFor();
  assert.equal(await newCardCategory.inputValue(), 'uncategorized');
  await newCardCategory.selectOption('practice');
  await studyCategory.selectOption('practice');
  const remove = page.getByRole('button', { name: 'Удалить категорию: Practice', exact: true });
  const before = await remove.boundingBox();
  await remove.click();
  const confirm = page.getByRole('button', { name: 'Точно удалить: Practice', exact: true });
  assert.equal((await confirm.boundingBox()).width, before.width);
  assert.equal(await confirm.textContent(), 'Точно?');
  await confirm.click();
  await confirm.waitFor({ state: 'detached' });
  assert.equal(await studyCategory.inputValue(), 'all');
  assert.equal(await newCardCategory.inputValue(), 'uncategorized');
  await page.getByRole('button', { name: 'Без категории (3)' }).click();
  await page.getByText('New word', { exact: true }).waitFor();
  console.log('Category smoke passed: independent study and catalog, term search, bulk creation, checked filter, category on creation, two-click deletion with preserved cards.');
} finally { await browser.close(); }
