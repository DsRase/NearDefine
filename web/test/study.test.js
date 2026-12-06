import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, modes, shownFace, start } from '../src/study.js';

for (const mode of modes) {
  test(mode.id + ': shuffle once, reveal opposite face, and visit all cards once', () => {
    const cards = [1,2,3,4].map(id => ({ id }));
    let session = start(cards, mode, () => 0);
    const visited = [];
    while (session.index < session.order.length) {
      visited.push(session.order[session.index].id);
      assert.equal(shownFace(session), mode.initialFace);
      session = {...session, revealed: true};
      assert.notEqual(shownFace(session), mode.initialFace);
      session = advance(session);
    }
    assert.deepEqual(visited, [2,3,4,1]);
    assert.deepEqual(cards.map(x => x.id), [1,2,3,4]);
    assert.equal(advance(session).index, 4);
  });
}
