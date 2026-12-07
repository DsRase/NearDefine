export const STUDY = 'study';
export const CLEANUP = 'cleanup';
export const SCORED_LIMIT = 50;

export const modes = [
  { id: 'front-first', label: 'Сначала лицевая', initialFace: 'front' },
  { id: 'back-first', label: 'Сначала оборот', initialFace: 'back' },
  { id: STUDY, label: 'Изучение', initialFace: 'front', scored: true },
  { id: CLEANUP, label: 'Уборка', initialFace: 'front', scored: true }
];

const noScore = { total: 0, known: 0 };

// Compare exact rates, treating an unrated card as 0/1.
const byRate = (a, b) => a.known * (b.total || 1) - b.known * (a.total || 1);

function chooseScored(cards, mode, history) {
  const withScore = cards.map(card => ({ card, ...(history.get(card.id) ?? noScore) }));
  const ordered = mode.id === CLEANUP
    ? withScore.filter(entry => entry.known * 2 > entry.total).sort((a, b) => byRate(b, a))
    : withScore.sort(byRate);
  return ordered.slice(0, SCORED_LIMIT).map(entry => entry.card);
}

export function start(cards, mode, random = Math.random, scores = []) {
  const history = new Map(scores.map(entry => [entry.card_id, entry]));
  const order = mode.scored ? chooseScored(cards, mode, history) : [...cards];
  if (!mode.scored) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  return { order, mode, history, index: 0, round: 1, revealed: false, answers: [], retries: [], missed: [] };
}

const opposite = face => face === 'front' ? 'back' : 'front';

export function shownFace(session) {
  const face = session.mode.id === STUDY && session.round % 2 === 0
    ? opposite(session.mode.initialFace) : session.mode.initialFace;
  return session.revealed ? opposite(face) : face;
}

export function flip(session) {
  return session.order[session.index] ? { ...session, revealed: !session.revealed } : session;
}

export function rate(session, known) {
  const card = session.order[session.index];
  if (!card) return session;
  const answer = { card_id: card.id, known };
  const advanced = { ...session, index: session.index + 1, revealed: false,
    ...(session.round === 1 ? { answers: [...session.answers, answer] } : { retries: [...session.retries, answer] })
  };
  if (session.mode.id !== STUDY) return advanced;

  const missed = known ? session.missed : [...session.missed, card];
  if (advanced.index === session.order.length && missed.length > 0) {
    return { ...advanced, order: missed, index: 0, round: session.round + 1, missed: [] };
  }
  return { ...advanced, missed };
}

export function cleanupSuggestions(session) {
  const picked = new Set(session.answers.filter(answer => answer.known).map(answer => answer.card_id));
  return session.order.filter(card => picked.has(card.id)).map(card => {
    const before = session.history.get(card.id) ?? noScore;
    return { card, total: before.total + 1, known: before.known + 1 };
  }).filter(entry => entry.known * 5 > entry.total * 4)
    .sort((a, b) => byRate(b, a)).slice(0, 5);
}

export function summarize(answers) {
  const known = answers.filter(answer => answer.known).length;
  return { total: answers.length, known, unknown: answers.length - known };
}

export function score({ total, known }) {
  const percentage = total ? (known / total) * 100 : 0;
  const tone = known * 5 < total * 2 ? 'low' : known * 5 < total * 3 ? 'middle' : 'high';
  return { percentage, tone: total ? tone : 'low' };
}
