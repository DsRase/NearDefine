import React, { useEffect, useState } from 'react';
import { CLEANUP, STUDY, cleanupSuggestions, flip, rate, shownFace, summarize } from './study.js';
import { CleanupDialog } from './CleanupDialog.jsx';
import { ScoreChart } from './Stats.jsx';

function tilt(e) {
  if (e.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = e.currentTarget.getBoundingClientRect();
  const x = Math.max(-1, Math.min(1, (e.clientX - box.left) / box.width * 2 - 1));
  const y = Math.max(-1, Math.min(1, (e.clientY - box.top) / box.height * 2 - 1));
  e.currentTarget.style.setProperty('--tilt-x', `${-y * 9}deg`);
  e.currentTarget.style.setProperty('--tilt-y', `${x * 9}deg`);
}

function resetTilt(e) {
  e.currentTarget.style.removeProperty('--tilt-x');
  e.currentTarget.style.removeProperty('--tilt-y');
}

function Toolbar({ session, exit, saving }) {
  return <div className="row"><button onClick={exit} disabled={saving}>К карточкам</button><span>{session.categoryLabel ? `${session.categoryLabel} · ` : ''}{session.mode.label}</span></div>;
}

function RunResult({ session, api, restart, exit, loading, busy, cards, onRemoveCard, feedback }) {
  const [saveState, setSaveState] = useState('saving');
  const [attempt, retry] = useState(0);
  const result = summarize(session.answers);
  const study = session.mode.id === STUDY;
  const cleanup = session.mode.id === CLEANUP;
  const available = new Set(cards.map(card => card.id));
  const suggestions = cleanup ? cleanupSuggestions(session).filter(entry => available.has(entry.card.id)) : [];

  useEffect(() => {
    let active = true;
    setSaveState('saving');
    api('/api/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: session.id, answers: session.answers,
        ...(session.retries.length ? { retries: session.retries } : {})
      })
    }).then(() => { if (active) setSaveState('saved'); })
      .catch(() => { if (active) setSaveState('error'); });
    return () => { active = false; };
  }, [session, api, attempt]);

  return <><Toolbar session={session} exit={exit} saving={saveState === 'saving' || loading || busy} />
    <div className="run-result">
    <h2>Тренировка завершена</h2>
    {study && <p className="muted">Результат первого круга</p>}
    <ScoreChart result={result} />
    <dl className="run-counters">
      <div><dt>Всего карточек</dt><dd>{result.total}</dd></div>
      <div><dt>Знаю</dt><dd>{result.known}</dd></div>
      <div><dt>Не знаю</dt><dd>{result.unknown}</dd></div>
    </dl>
    {study && <p className="study-mastered">Все карточки освоены. Кругов: {session.round}.</p>}
    {saveState === 'saving' && <p className="muted" role="status">Сохраняем результат…</p>}
    {saveState === 'error' && <div className="save-error">
      <p className="error" role="alert">Не удалось сохранить результат. Если уйти сейчас, он может не попасть в статистику.</p>
      <button onClick={() => retry(x => x + 1)}>Повторить сохранение</button>
    </div>}
    <button className="primary" disabled={busy || loading || saveState === 'saving'} onClick={restart}>Пройти ещё раз</button>
  </div>
    {cleanup && saveState === 'saved' && <CleanupDialog suggestions={suggestions} busy={busy}
      onRemoveCard={onRemoveCard} feedback={feedback} />}
  </>;
}

export function Training({ api, session, setSession, train, feedback, loading, busy, cards, onRemoveCard }) {
  const card = session.order[session.index];
  const face = card && shownFace(session);
  function mark(known) {
    setSession(current => current?.id === session.id && current.index === session.index && current.round === session.round
      ? rate(current, known) : current);
  }
  return <section className="panel training" aria-label="Тренировка">
    {card ? <>
      <Toolbar session={session} exit={() => setSession(null)} />
      <p className="muted progress" role="status">{session.mode.id === STUDY ? `Круг ${session.round} · ` : ''}
        Карточка {session.index + 1} из {session.order.length}</p>
      <div key={`${session.round}:${card.id}`} className="tilt-zone" onPointerMove={tilt} onPointerLeave={resetTilt} onPointerCancel={resetTilt}>
        <button className="study-face" onClick={() => setSession(flip)} aria-label="Перевернуть карточку" aria-describedby="study-current-face">
          <span key={face} id="study-current-face" className="face-content" aria-live="polite">
            <small>{face === 'front' ? 'Лицевая сторона' : 'Оборот'}</small>
            <span className={face === 'back' && card.back.length > 100 ? 'face-text dense' : 'face-text'}>{card[face]}</span>
            {face === 'back' && card.image_url && <img src={card.image_url} alt="Иллюстрация к обороту карточки" />}
          </span>
        </button>
      </div>
      <div className="rating">
        <button className="rate-unknown" aria-label="Не знаю" title="Не знаю" onClick={() => mark(false)}>×</button>
        <button className="rate-known" aria-label="Знаю" title="Знаю" onClick={() => mark(true)}>✓</button>
      </div>
    </> : <RunResult key={session.id} session={session} api={api} restart={() => train(session.mode)}
      exit={() => setSession(null)} loading={loading} busy={busy} cards={cards}
      onRemoveCard={onRemoveCard} feedback={feedback} />}
    {feedback && <p className={feedback.error ? 'error' : 'success'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
  </section>;
}
