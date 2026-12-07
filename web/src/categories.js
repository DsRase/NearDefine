export const ALL_CARDS = 'all';
export const NO_CATEGORY = 'uncategorized';
export const NO_CATEGORY_LABEL = 'Без категории';

export function inCategory(card, category) {
  if (category === ALL_CARDS) return true;
  if (category === NO_CATEGORY) return card.category == null;
  return card.category === category;
}

export function selectCards(cards, category) {
  return category === ALL_CARDS ? cards : cards.filter(card => inCategory(card, category));
}

export function cardTerm(card) {
  return card.front.replace(/\s+\[[^\[\]\r\n]+\]\s*$/u, '').trim();
}

export function termMatches(card, query) {
  return card.front.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}
