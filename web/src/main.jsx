import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CLEANUP, modes, start } from './study.js';
import { ALL_CARDS, NO_CATEGORY, NO_CATEGORY_LABEL, selectCards } from './categories.js';
import { Catalog } from './Catalog.jsx';
import { Stats } from './Stats.jsx';
import { Training } from './Training.jsx';
import './style.css';

async function api(path, options) {
  const result = await fetch(path, options);
  if (!result.ok) {
    const { detail } = await result.json().catch(() => ({}));
    throw new Error(typeof detail === 'string' ? detail : 'Проверь поля и попробуй ещё раз.');
  }
  return result.status === 204 ? undefined : result.json();
}

function App() {
  const [cards, setCards] = useState([]);
  const [category, setCategory] = useState(ALL_CARDS);
  const [categories, setCategories] = useState([]);
  const [newCategory, setNewCategory] = useState(NO_CATEGORY);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [trainingFeedback, setTrainingFeedback] = useState(null);
  const [session, setSession] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const dialog = useRef(null);
  const imageField = useRef(null);
  const [imageFile, setImageFile] = useState(null);
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    if (!imageFile || session) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile, Boolean(session)]);

  function chooseImage(e) {
    const file = e.target.files[0];
    if (file && (!/\.(png|jpe?g)$/i.test(file.name)
      || (file.type && !['image/png', 'image/jpeg'].includes(file.type))
      || file.size > 5 * 1024 * 1024)) {
      e.target.value = '';
      setImageFile(null);
      setFeedback({ error: true, text: 'Выбери PNG, JPG или JPEG не больше 5 МБ.' });
      return;
    }
    setImageFile(file ?? null);
    setFeedback(null);
  }

  async function readCatalog() {
    const [latestCards, latestCategories] = await Promise.all([api('/api/cards'), api('/api/categories')]);
    setCards(latestCards);
    setCategories(latestCategories);
    const exists = value => latestCategories.some(item => item.id === value);
    setCategory(current => current === NO_CATEGORY || exists(current) ? current : ALL_CARDS);
    setNewCategory(current => exists(current) ? current : NO_CATEGORY);
    return latestCards;
  }

  async function load() {
    setLoading(true);
    setFeedback(null);
    try { await readCatalog(); }
    catch (e) { setFeedback({ error: true, text: e.message }); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function create(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = new FormData(form);
    if (!body.get('image')?.name) body.delete('image');
    if (newCategory === NO_CATEGORY) body.delete('category');
    setBusy(true);
    setFeedback(null);
    try {
      const card = await api('/api/cards', { method: 'POST', body });
      setCards(prev => [card, ...prev]);
      form.reset();
      setNewCategory(NO_CATEGORY);
      setImageFile(null);
      setFeedback({ text: 'Карточка добавлена.' });
    } catch (e) { setFeedback({ error: true, text: e.message }); }
    finally { setBusy(false); }
  }

  function confirmRemove(card) {
    setFeedback(null);
    setDeleteTarget(card);
    dialog.current.showModal();
  }

  async function remove() {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    dialog.current.close();
    setBusy(true);
    setFeedback(null);
    try {
      await api('/api/cards/' + id, { method: 'DELETE' });
      setCards(prev => prev.filter(c => c.id !== id));
      setFeedback({ text: 'Карточка удалена.' });
    } catch (e) { setFeedback({ error: true, text: e.message }); }
    finally { setBusy(false); }
  }

  async function createCategory(name, cardIds) {
    setBusy(true);
    try {
      const created = await api('/api/categories', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, card_ids: cardIds })
      });
      const selected = new Set(cardIds);
      setCategories(prev => [...prev, created]);
      setCards(prev => prev.map(card => selected.has(card.id) ? { ...card, category: created.id } : card));
    } finally { setBusy(false); }
  }

  async function removeCategory(id) {
    setBusy(true);
    try {
      await api('/api/categories/' + encodeURIComponent(id), { method: 'DELETE' });
      setCategories(prev => prev.filter(item => item.id !== id));
      setCategory(current => current === id ? ALL_CARDS : current);
      setNewCategory(current => current === id ? NO_CATEGORY : current);
      setCards(prev => prev.map(card => card.category === id ? { ...card, category: null } : card));
    } finally { setBusy(false); }
  }

  async function train(mode) {
    setLoading(true);
    setFeedback(null);
    setTrainingFeedback(null);
    try {
      const [latest, scores] = await Promise.all([readCatalog(), mode.scored ? api('/api/card-scores') : []]);
      const trainingCards = selectCards(latest, category);
      const next = start(trainingCards, mode, undefined, scores);
      if (!next.order.length) {
        setSession(null);
        setTrainingFeedback({ text: mode.id === CLEANUP
          ? 'Нет карточек с результатом выше 50% в выбранной категории.'
          : 'В выбранной категории пока нет карточек.' });
        return;
      }
      setImageFile(null);
      setSession({ ...next, id: crypto.randomUUID(), categoryLabel: category === ALL_CARDS ? null : categoryLabel });
    } catch (e) {
      const error = { error: true, text: e.message };
      if (session) setFeedback(error);
      else setTrainingFeedback(error);
    } finally { setLoading(false); }
  }

  const visibleCards = selectCards(cards, category);
  const categoryLabel = category === NO_CATEGORY ? NO_CATEGORY_LABEL : categories.find(item => item.id === category)?.name;

  return <main>
    <header><span className="badge">ND</span><div><h1>NearDefine</h1><p>Карточки для слов и терминов</p></div></header>
    {session ? <Training api={api} session={session} setSession={setSession} train={train}
      feedback={feedback} loading={loading} busy={busy} cards={cards} onRemoveCard={confirmRemove} /> : <>
      <section className="panel"><h2>Тренировка</h2>
        <div className="category-control">
          <label htmlFor="card-category">Категория</label>
          <select id="card-category" value={category} disabled={loading || busy}
            onChange={event => { setCategory(event.target.value); setTrainingFeedback(null); }}>
            <option value={ALL_CARDS}>Все карточки</option>
            <option value={NO_CATEGORY}>{NO_CATEGORY_LABEL}</option>
            {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        <div className="actions">{modes.map(mode =>
          <button key={mode.id} className="primary" disabled={loading || busy || !visibleCards.length} onClick={() => train(mode)}>{mode.label}</button>
        )}</div>
        {trainingFeedback && <p className={trainingFeedback.error ? 'error' : 'muted'}
          role={trainingFeedback.error ? 'alert' : 'status'}>{trainingFeedback.text}</p>}
      </section>
      <section className="panel"><h2>Новая карточка</h2>
        <form onSubmit={create}>
          <div className="fields">
            <label>Лицевая сторона<textarea name="front" rows="6" maxLength="4000" required /></label>
            <label>Оборот<textarea name="back" rows="6" maxLength="4000" required /></label>
            <div className="file-control">
              <input ref={imageField} name="image" type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                onChange={chooseImage} hidden />
              <button type="button" className="image-square picker" aria-label={preview ? 'Заменить картинку' : 'Добавить картинку'}
                title="PNG, JPG или JPEG до 5 МБ" onClick={() => imageField.current.click()}>
                {preview ? <img src={preview} alt="" /> : <span aria-hidden="true">+</span>}
              </button>
              {preview && <button className="clear-image" type="button" aria-label="Убрать выбранную картинку"
                onClick={() => { imageField.current.value = ''; setImageFile(null); }}>×</button>}
            </div>
          </div>
          <div className="new-card-actions">
            <button type="submit" className="primary" disabled={busy || loading}>Добавить карточку</button>
            <label className="new-card-category">Категория новой карточки
              <select name="category" value={newCategory} disabled={busy || loading}
                onChange={event => setNewCategory(event.target.value)}>
                <option value={NO_CATEGORY}>{NO_CATEGORY_LABEL}</option>
                {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
          </div>
        </form>
        {feedback && <p className={feedback.error ? 'error' : 'success'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
      </section>
      <Stats api={api} cards={cards} />
      <Catalog cards={cards} categories={categories} loading={loading} busy={busy} onRefresh={load}
        onRemoveCard={confirmRemove}
        onCreateCategory={createCategory} onRemoveCategory={removeCategory} />
      <footer><a href="/docs">Документация API</a></footer>
    </>}
    <dialog ref={dialog} onClose={() => setDeleteTarget(null)} aria-labelledby="delete-title"><h2 id="delete-title">Удалить карточку?</h2>
      <p>{deleteTarget?.front}</p><div className="actions"><button autoFocus onClick={() => dialog.current.close()}>Отмена</button>
      <button className="danger" onClick={remove}>Да, удалить</button></div></dialog>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
