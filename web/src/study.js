export const modes = [
  { id: 'front-first', label: 'Сначала лицевая', initialFace: 'front' },
  { id: 'back-first', label: 'Сначала оборот', initialFace: 'back' }
];

export function start(cards, mode, random = Math.random) {
  const order = [...cards];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { order, mode, index: 0, revealed: false, answers: [] };
}

export function shownFace(session) {
  const face = session.mode.initialFace;
  return session.revealed ? (face === 'front' ? 'back' : 'front') : face;
}

export function flip(session) {
  return session.order[session.index] ? { ...session, revealed: !session.revealed } : session;
}

export function rate(session, known) {
  const card = session.order[session.index];
  if (!card) return session;
  return { ...session, index: session.index + 1, revealed: false,
    answers: [...session.answers, { card_id: card.id, known }] };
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
