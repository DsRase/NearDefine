## Decisions
- Category filtering happens before computing the top or bottom 50. Unrated cards count as 0% for study and are excluded from cleanup.
- The study session starts front-first; each round changes starting face and contains only cards rated unknown in the previous round.
- A completed session is recorded once. The result on the dashboard uses first-pass counts. Each retry adds to per-card ratings.
- Cleanup tests cards with historical success strictly above 50%. Suggestions are restricted to cards marked known in the current cleanup and success strictly above 80% after adding that answer. Deletion is explicit and confirmed like deletion from the catalog.
- Backdrop clicks dismiss dialogs, not clicks on the content.
