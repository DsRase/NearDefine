import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { advance, modes, shownFace, start } from './study.js';
import './style.css';

async function api(path, options) {
  const result = await fetch('/api/cards' + path, options);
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

  async function load() {
    setLoading(true);
    setFeedback(null);
    try { setCards(await api('')); }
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
      const card = await api('', { method: 'POST', body });
      setCards(prev => [card, ...prev]);
      form.reset();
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
      await api('/' + id, { method: 'DELETE' });
      setCards(prev => prev.filter(c => c.id !== id));
      setFeedback({ text: 'Карточка удалена.' });
    } catch (e) { setFeedback({ error: true, text: e.message }); }
    finally { setBusy(false); }
  }

  async function train(mode) {
    setLoading(true);
    setFeedback(null);
    try {
      const latest = await api('');
      setCards(latest);
      setSession(latest.length ? start(latest, mode) : null);
    } catch (e) { setFeedback({ error: true, text: e.message }); }
    finally { setLoading(false); }
  }

  const card = session && session.order[session.index];
  const face = card && shownFace(session);
  return <main>
    <header><span className="badge">ND</span><div><h1>NearDefine</h1><p>Карточки для слов и терминов</p></div></header>
    {session ? <section className="panel training" aria-label="Тренировка">
      <div className="row"><button onClick={() => setSession(null)}>К карточкам</button><span>{session.mode.label}</span></div>
      {card ? <>
        <p className="muted" role="status">Карточка {session.index + 1} из {session.order.length}</p>
        <div className="study-face"><small>{face === 'front' ? 'Лицевая сторона' : 'Оборот'}</small>
          <p>{card[face]}</p>
          {face === 'back' && card.image_url && <img src={card.image_url} alt="Иллюстрация к обороту карточки" />}
        </div>
        <button className="primary" onClick={() => setSession(s => s.revealed ? advance(s) : {...s, revealed:true})}>
          {session.revealed ? (session.index + 1 === session.order.length ? 'Завершить' : 'Следующая') : 'Перевернуть'}
        </button>
      </> : <div className="study-face"><h2>Тренировка завершена</h2><p>Пройдено карточек: {session.order.length}</p>
        <button className="primary" disabled={loading} onClick={() => train(session.mode)}>Пройти ещё раз</button></div>}
      {session && feedback && <p role="alert">{feedback.text}</p>}
    </section> : <>
      <section className="panel"><h2>Тренировка</h2><div className="actions">{modes.map(mode =>
        <button key={mode.id} className="primary" disabled={loading || busy || !cards.length} onClick={() => train(mode)}>{mode.label}</button>
      )}</div></section>
      <section className="panel"><h2>Новая карточка</h2>
        <form onSubmit={create}>
          <div className="fields"><label>Лицевая сторона<textarea name="front" rows="3" maxLength="4000" required /></label>
          <label>Оборот<textarea name="back" rows="3" maxLength="4000" required /></label></div>
          <label>Картинка на оборот <span className="muted">(необязательно, до 5 МБ)</span>
            <input name="image" type="file" accept="image/png,image/jpeg,image/webp" /></label>
          <button type="submit" className="primary" disabled={busy}>Добавить карточку</button>
        </form>
        {feedback && <p className={feedback.error ? 'error' : 'success'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
      </section>
      <section className="panel"><div className="row"><h2>Все карточки <span className="muted">({cards.length})</span></h2>
        <button disabled={loading || busy} onClick={load}>Обновить</button></div>
        {loading ? <p>Загрузка…</p> : cards.length ? <ul>{cards.map(c => <li key={c.id}>
          <div><strong>{c.front}</strong><p>{c.back}</p>{c.image_url && <small className="muted">С картинкой</small>}</div>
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
