import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.env.SMOKE_URL || 'http://127.0.0.1:18091';
const client = chromium;
const browser = await client.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({viewport:{width:375,height:720}});
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGNkaGCAAyYGBmI4ABoEAIhjNExLAAAAAElFTkSuQmCC','base64');
const card = {front:'Saffron front',back:'Saffron back'};
try {
  const img = Buffer.from(process.env.SMOKE_PNG || png.toString('base64'),'base64');
  await page.goto(url);
  await page.getByText('Пока нет карточек.', {exact:false}).waitFor();
  await page.getByLabel('Лицевая сторона', {exact:true}).fill(card.front);
  await page.getByLabel('Оборот', {exact:true}).fill(card.back);
  await page.locator('input[type=file]').setInputFiles({name:'card.png',mimeType:'image/png',buffer:img});
  await page.getByRole('button',{name:'Добавить карточку'}).click();
  await page.getByText('Карточка добавлена.',{exact:true}).waitFor();
  const added = await page.request.post(url + '/api/cards', {multipart:{front:'Cache front',back:'Cache back'}});
  assert.equal(added.status(),201);
  await page.getByRole('button',{name:'Обновить'}).click();
  await page.getByText('Cache front',{exact:true}).waitFor();
  async function study(label, side, expected){
    await page.getByRole('button',{name:label}).click();
    const seen=[];
    for (let i=0;i<expected.length;i++){
      const pane = page.locator('.study-face');
      await pane.locator('small').getByText(side==='front'?'Лицевая сторона':'Оборот',{exact:true}).waitFor();
      const text = await pane.locator('p').textContent();
      const hasImage = text.startsWith('Saffron');
      if (hasImage && side==='back') await pane.locator('img').evaluate(el=>el.decode());
      assert.equal(await pane.locator('img').count(),hasImage && side==='back' ? 1:0);
      seen.push(text);
      await page.getByRole('button',{name:'Перевернуть'}).click();
      await pane.locator('small').getByText(side==='front'?'Оборот':'Лицевая сторона',{exact:true}).waitFor();
      if (hasImage && side==='front') await pane.locator('img').evaluate(el=>el.decode());
      assert.equal(await pane.locator('img').count(),hasImage && side==='front' ? 1:0);
      await page.getByRole('button',{name:i+1===expected.length?'Завершить':'Следующая',exact:true}).click();
    }
    assert.deepEqual(seen.sort(),expected.slice().sort());
    await page.getByRole('heading',{name:'Тренировка завершена'}).waitFor();
    await page.getByRole('button',{name:'К карточкам'}).click();
  }
  await study('Сначала лицевая','front',['Saffron front','Cache front']);
  await study('Сначала оборот','back',['Saffron back','Cache back']);
  const list = await (await page.request.get(url + '/api/cards')).json();
  const imgPath = list.find(x=>x.front===card.front).image_url;
  await page.getByRole('button',{name:'Удалить карточку: '+card.front}).click();
  await page.getByRole('button',{name:'Отмена',exact:true}).click();
  assert.equal(await page.locator('li').getByText(card.front,{exact:true}).count(),1);
  await page.getByRole('button',{name:'Удалить карточку: '+card.front}).click();
  await page.getByRole('button',{name:'Да, удалить',exact:true}).click();
  await page.getByText('Карточка удалена.',{exact:true}).waitFor();
  assert.equal((await page.request.get(url+imgPath)).status(),404);
  await study('Сначала лицевая','front',['Cache front']);
  await study('Сначала оборот','back',['Cache back']);
  console.log('Browser smoke passed: form upload, API creation, both study directions and image visibility, cancel and confirm deletion, no deleted card in fresh sessions.');
} finally { await browser.close(); }
