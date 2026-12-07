## ADDED Requirements
### Requirement: Category creation and assignment
Users SHALL be able to assign a category when adding a card. Users SHALL be able to create a named category with zero or more cards selected from the full catalog, using front-only search and a selected-only option.
#### Scenario: Confirm creation
- **WHEN** the learner confirms a new category
- **THEN** the category is appended and selected cards are moved into it
#### Scenario: Cancel creation
- **WHEN** the learner cancels
- **THEN** no category or card is changed
### Requirement: Independent catalog and category removal
The catalog SHALL present ordered, collapsible category blocks and shared front-only search, independently of training selection.
#### Scenario: Confirm removal
- **WHEN** the learner clicks the removal button and confirms by clicking it again
- **THEN** the category disappears and its cards and attempts remain; the cards appear under the first, protected uncategorised block
### Requirement: Ranking percentages
The dashboard SHALL show the same score colors as the training result, with compact text. Rankings SHALL display only front and success rate and be ordered by the number of corresponding marks.
#### Scenario: All answers unknown
- **WHEN** a listed card has zero correct answers
- **THEN** the dashboard shows 0% for that card
