## ADDED Requirements
### Requirement: Study weak cards
Study SHALL select up to 50 cards with the lowest historical success rates in the current category or all cards, starting from the front. It SHALL retry only cards marked unknown and alternate the starting face per round.
#### Scenario: An answer is marked unknown
- **WHEN** a study round ends and some cards were marked unknown
- **THEN** only those cards appear in the next round with the opposite initial face
### Requirement: Cleanup suggestions
Cleanup SHALL test up to 50 highest-scoring cards whose success exceeds 50%. It SHALL show at most five suggestions that were marked known in that session and have a resulting success rate above 80%.
#### Scenario: Dismiss cleanup without deletion
- **WHEN** the learner closes the suggestions without confirming any deletion
- **THEN** every card remains in the collection
### Requirement: Readable statistics and dismissible dialogs
The dashboard SHALL visually distinguish known from unknown and high from low. The add-category and cleanup dialogs SHALL close when clicking the backdrop.
#### Scenario: Click the backdrop
- **WHEN** the learner clicks outside an open dialog
- **THEN** the dialog closes as if the close icon was clicked
