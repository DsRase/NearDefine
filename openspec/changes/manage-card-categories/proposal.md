## Why
Make the catalog usable independently of the category selected for training. Give the user a way to organise their own cards and see the percentage they know.

## What Changes
- Add categories with optional cards, assign new cards to categories, and remove categories without losing cards.
- Render searchable collapsible category blocks.
- Show a color-coded recent result and success percentages in rankings.

## Capabilities
### New Capabilities
- `category-management`: persistent categories, catalog controls and updated rankings.

## Impact
SQLite, FastAPI categories and cards routes, statistics response, and React catalog.
