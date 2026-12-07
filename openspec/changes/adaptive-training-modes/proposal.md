## Why
Make limited training runs useful for both reviewing weak cards and identifying mastered cards.

## What Changes
- Add «Изучение» and «Уборка» without changing the existing modes.
- Make individual retry attempts contribute to each card's success rate.
- Improve visual separation in statistics and dismiss both dialogs on backdrop click.

## Capabilities
### New Capabilities
- `adaptive-training`: selection by success rate, retry rounds and cleanup suggestions.

## Impact
Training state and React UI, SQLite history and FastAPI, existing catalog dialog.
