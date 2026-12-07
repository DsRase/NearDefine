import React, { useEffect, useRef } from 'react';
import { cardTerm } from './categories.js';
import { useBackdropDismiss } from './dialog.js';
import './training-modes.css';

const percentage = new Intl.NumberFormat('ru', { style: 'percent', maximumFractionDigits: 1 });

export function CleanupDialog({ suggestions, busy, onRemoveCard, feedback }) {
  const dialog = useRef(null);
  const dismiss = () => dialog.current.close();
  const backdrop = useBackdropDismiss(dismiss);

  useEffect(() => {
    const element = dialog.current;
    if (!element.open) element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  return <dialog ref={dialog} className="cleanup-dialog" aria-labelledby="cleanup-title" {...backdrop}>
    <div className="cleanup-heading">
      <h2 id="cleanup-title">Кандидаты на удаление</h2>
      <button type="button" className="cleanup-close" aria-label="Закрыть" autoFocus
        onClick={dismiss}>×</button>
    </div>
    {suggestions.length ? <>
      <p className="muted">Карточки, которые ты отметил «Знаю», с результатом выше 80%. Удалять их необязательно.</p>
      <ul className="cleanup-candidates">{suggestions.map(({ card, known, total }) =>
        <li key={card.id}><strong>{cardTerm(card) || card.front}</strong>
          <span>{percentage.format(known / total)}</span>
          <button type="button" className="danger" disabled={busy} aria-label={'Удалить карточку: ' + card.front}
            onClick={() => onRemoveCard(card)}>Удалить</button>
        </li>)}</ul>
    </> : <p className="muted">Нет карточек, подходящих для удаления.</p>}
    {feedback?.error && <p className="error" role="alert">{feedback.text}</p>}
  </dialog>;
}
