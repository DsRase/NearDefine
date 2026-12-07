import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_CARDS, NO_CATEGORY, cardTerm, selectCards, termMatches } from '../src/categories.js';

const cards = [
  { id: 'legacy' }, { id: 'personal', category: null },
  { id: 'academic', category: 'ielts' }, { id: 'tech', category: 'programming' }
];

test('category selection includes all by default, distinguishes uncategorized cards, and does not fall back for an empty topic', () => {
  assert.deepEqual(selectCards(cards, ALL_CARDS), cards);
  assert.deepEqual(selectCards(cards, NO_CATEGORY), cards.slice(0, 2));
  assert.deepEqual(selectCards(cards, 'programming'), [cards[3]]);
  assert.deepEqual(selectCards(cards, 'medicine'), []);
});

test('catalog search matches the full front only, not the definition', () => {
  const card = { front: 'Write [raɪt]', back: 'Marks on a page' };
  assert.equal(cardTerm(card), 'Write');
  assert.equal(termMatches(card, '  RIT  '), true);
  assert.equal(termMatches(card, 'marks'), false);
  assert.equal(termMatches(card, 'raɪt'), true);
  assert.equal(termMatches(card, ''), true);
});
