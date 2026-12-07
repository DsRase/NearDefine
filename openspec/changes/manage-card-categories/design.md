## Decisions
- Cards have zero or one category. Selecting existing cards when creating a category moves them. Removing a category atomically sends its cards to the uncategorised group and does not erase their IDs, images or attempts.
- The system group is always first and cannot be removed. New categories append in creation order, including empty categories.
- Catalog and training selection are independent. Both catalog and category-dialog searches inspect only card fronts; the dialog can additionally show only selected candidates.
- The top lists are ordered by the number of the corresponding marks. Each row displays the proportion of correct answers out of all answers for the card.
