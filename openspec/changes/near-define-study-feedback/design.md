## Decisions
- A completed session sends one idempotent request with its full answer snapshot. Partial sessions never write statistics. Keep historical totals after deletion but rank only existing cards.
- Scores from 0 to below 40% are red; 40 to below 60% yellow; 60% and above green. Dashboard counts above, below, and exactly 50% separately.
- Store image originals; contain them in fixed squares. Keep legacy WebP readable but reject new WebP uploads.
- Seed only once per database in one transaction. IDs are deterministic; a seed marker prevents deleted starter cards reappearing on restart.
