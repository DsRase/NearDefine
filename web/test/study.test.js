import test from 'node:test';
import assert from 'node:assert/strict';
import { CLEANUP, STUDY, cleanupSuggestions, flip, modes, rate, score, shownFace, start, summarize } from '../src/study.js';

for (const mode of modes.filter(mode => !mode.scored)) {
  test(mode.id + ': flipping does not advance, rating advances once and restores initial face', () => {
    const cards = [1, 2, 3, 4].map(id => ({ id }));
    let session = start(cards, mode, () => 0);
    const visited = [];
    while (session.index < session.order.length) {
      const index = session.index;
      visited.push(session.order[index].id);
      assert.equal(shownFace(session), mode.initialFace);
      session = flip(session);
      assert.equal(session.index, index);
      assert.notEqual(shownFace(session), mode.initialFace);
      assert.equal(shownFace(flip(session)), mode.initialFace);
      session = rate(session, index % 2 === 0);
    }
    assert.deepEqual(visited, [2, 3, 4, 1]);
    assert.deepEqual(cards.map(x => x.id), [1, 2, 3, 4]);
    assert.equal(rate(session, true), session);
    assert.deepEqual(session.answers, [
      { card_id: 2, known: true }, { card_id: 3, known: false },
      { card_id: 4, known: true }, { card_id: 1, known: false }
    ]);
    assert.deepEqual(summarize(session.answers), { total: 4, known: 2, unknown: 2 });
  });
}
test('result colours start at exact 40 and 60 percent', () => {
  for (const [known, tone] of [[0, 'low'], [39, 'low'], [40, 'middle'], [59, 'middle'], [60, 'high'], [100, 'high']]) {
    assert.deepEqual(score({ total: 100, known }), { percentage: known, tone });
  }
});

const modeFor = id => modes.find(mode => mode.id === id);
const cardsWithIds = ids => ids.map(id => ({ id }));
const results = (id, known, total) => ({ card_id: id, known, total });

test('study chooses at most 50 lowest rates, treating unrated as zero and breaking ties by deck order', () => {
  const cards = cardsWithIds(['known', 'mixed', 'zero', ...Array.from({ length: 52 }, (_, i) => String(i))]);
  const history = [results('known', 8, 8), results('mixed', 2, 5), results('zero', 0, 7)];
  const session = start(cards, modeFor(STUDY), () => 0, history);
  assert.deepEqual(session.order.map(c => c.id), ['zero', ...Array.from({ length: 49 }, (_, i) => String(i))]);
});

test('study alternates starting sides, repeats only previous misses, and separates the first-pass score', () => {
  let session = start(cardsWithIds(['a', 'b', 'c']), modeFor(STUDY));
  assert.equal(shownFace(session), 'front');
  session = rate(rate(rate(session, false), true), false);
  assert.equal(session.round, 2);
  assert.deepEqual(session.order.map(c => c.id), ['a', 'c']);
  assert.equal(shownFace(session), 'back');
  assert.equal(shownFace(flip(session)), 'front');
  session = rate(rate(session, true), false);
  assert.equal(session.round, 3);
  assert.deepEqual(session.order.map(c => c.id), ['c']);
  assert.equal(shownFace(session), 'front');
  session = rate(session, true);
  assert.equal(session.index, session.order.length);
  assert.deepEqual(summarize(session.answers), { total: 3, known: 1, unknown: 2 });
  assert.deepEqual(session.retries, [
    { card_id: 'a', known: true }, { card_id: 'c', known: false }, { card_id: 'c', known: true }
  ]);
});

test('cleanup selects strictly above 50%, limits to 50 and only suggests current wins strictly above 80%', () => {
  const perfects = Array.from({ length: 55 }, (_, i) => `extra-${i}`);
  const candidates = ['half', 'unknown', 'strictly-above', 'exactly-80-after-win', 'lost-today', 'below-after-win'];
  const history = [
    results('half', 1, 2), results('strictly-above', 4, 5),
    results('exactly-80-after-win', 3, 4), results('lost-today', 9, 10), results('below-after-win', 3, 5)
  ];
  let session = start(cardsWithIds(candidates), modeFor(CLEANUP), () => 0, history);
  assert.deepEqual(session.order.map(c => c.id), ['lost-today', 'strictly-above', 'exactly-80-after-win', 'below-after-win']);
  assert.equal(shownFace(session), 'front');
  session = rate(rate(rate(rate(session, false), true), true), true);
  assert.equal(session.index, 4);
  assert.equal(session.round, 1);
  assert.deepEqual(cleanupSuggestions(session).map(e => [e.card.id, e.known, e.total]), [['strictly-above', 5, 6]]);

  session = start(cardsWithIds([...candidates, ...perfects]), modeFor(CLEANUP), () => 0,
    [...history, ...perfects.map(id => results(id, 1, 1))]);
  assert.deepEqual(session.order.map(c => c.id), perfects.slice(0, 50));
  while (session.index < session.order.length) session = rate(session, true);
  assert.deepEqual(cleanupSuggestions(session).map(e => e.card.id), perfects.slice(0, 5));
  assert.deepEqual(start(cardsWithIds(['half', 'unknown']), modeFor(CLEANUP), () => 0, history).order, []);
});
