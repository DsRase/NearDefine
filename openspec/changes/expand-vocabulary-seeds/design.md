## Decisions
- Built-in cards have a category; user-created cards remain uncategorized. The API adds a nullable category to the card response. Existing built-in IELTS cards are tagged by their original stable IDs without restoring any previously deleted ones.
- The expansion is a one-time transaction with a marker. Retrying or restarting does not insert duplicates or restore deleted starter cards.
- Category selection is local to the page and filters both the list and the cards used by either training direction. Existing run history keeps the original scores.
