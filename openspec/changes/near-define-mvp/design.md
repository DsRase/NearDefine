## Context
Single local user, no public exposure. The content of each side is independent plain text.
## Goals / Non-Goals
Keep one card collection and two study directions, without spaced repetition or authentication. Make creation available to agents via HTTP.
## Decisions
- FastAPI serves compiled React and an OpenAPI contract on the same origin; Docker publishes only to loopback.
- SQLite stores card IDs, text and optional image keys; object storage stays private. The API streams images by card ID.
- A session takes a shuffled snapshot of the saved collection. A mode registry defines which face starts; the session controls shuffling, reveal and progression for both modes.
- Delete with explicit UI confirmation. Remove the image by its unique key, and do not report success if object deletion fails.
## Risks / Trade-offs
Unauthenticated access is limited to local use. An open session is a snapshot; deletions are guaranteed to be excluded from new sessions. SQLite and S3 do not share an atomic commit.
