import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { modes, start } from './study.js';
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
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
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

  async function load() {
    setLoading(true);
    setFeedback(null);
    try { setCards(await api('/api/cards')); }
    catch (e) { setFeedback({ error: true, text: e.message }); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function create(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = new FormData(form);
    if (!body.get('image')?.name) body.delete('image');
    setBusy(true);
    setFeedback(null);
    try {
      const card = await api('/api/cards', { method: 'POST', body });
      setCards(prev => [card, ...prev]);
      form.reset();
      setImageFile(null);
      setFeedback({ text: 'Карточка добавлена.' });
    } catch (e) { setFeedback({ error: true, text: e.message }); }
    finally { setBusy(false); }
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

  async function train(mode) {
    setLoading(true);
    setFeedback(null);
    try {
      const latest = await api('/api/cards');
      setCards(latest);
      setImageFile(null);
      setSession(latest.length ? { ...start(latest, mode), id: crypto.randomUUID() } : null);
    } catch (e) { setFeedback({ error: true, text: e.message }); }
    finally { setLoading(false); }
  }

  return <main>
    <header><span className="badge">ND</span><div><h1>NearDefine</h1><p>Карточки для слов и терминов</p></div></header>
    {session ? <Training api={api} session={session} setSession={setSession} train={train}
      feedback={feedback} loading={loading} /> : <>
      <section className="panel"><h2>Тренировка</h2><div className="actions">{modes.map(mode =>
        <button key={mode.id} className="primary" disabled={loading || busy || !cards.length} onClick={() => train(mode)}>{mode.label}</button>
      )}</div></section>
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
          <button type="submit" className="primary" disabled={busy}>Добавить карточку</button>
        </form>
        {feedback && <p className={feedback.error ? 'error' : 'success'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
      </section>
      <Stats api={api} cards={cards} />
      <section className="panel"><div className="row"><h2>Все карточки <span className="muted">({cards.length})</span></h2>
        <button disabled={loading || busy} onClick={load}>Обновить</button></div>
        {loading ? <p>Загрузка…</p> : cards.length ? <ul>{cards.map(c => <li key={c.id}>
          <div className="image-square list-image">{c.image_url && <img src={c.image_url} alt="Иллюстрация" loading="lazy" />}</div>
          <div className="card-copy"><strong>{c.front}</strong><p>{c.back}</p></div>
          <button className="danger" disabled={busy} aria-label={'Удалить карточку: ' + c.front}
            onClick={() => {setDeleteTarget(c); dialog.current.showModal();}}>Удалить</button></li>)}</ul> :
          <p className="muted">Пока нет карточек. Добавь первую или отправь её через API.</p>}
      </section>
      <dialog ref={dialog} onClose={() => setDeleteTarget(null)} aria-labelledby="delete-title"><h2 id="delete-title">Удалить карточку?</h2>
        <p>{deleteTarget?.front}</p><div className="actions"><button autoFocus onClick={() => dialog.current.close()}>Отмена</button>
        <button className="danger" onClick={remove}>Да, удалить</button></div></dialog>
      <footer><a href="/docs">Документация API</a></footer>
    </>}
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
