import test from 'node:test';
import assert from 'node:assert/strict';
import { flip, modes, rate, score, shownFace, start, summarize } from '../src/study.js';

for (const mode of modes) {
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
