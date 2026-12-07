## ADDED Requirements
### Requirement: Expanded vocabulary
NearDefine SHALL make 390 additional starter cards available: 50 IELTS Academic, 100 basic conversation, 100 more advanced conversation, and 20 each for household, work, study, hobbies, nature, medicine and programming. Each card SHALL have pronunciation, an English definition, three same-sense synonyms or close paraphrases, and two examples with the headword masked.

#### Scenario: An existing installation upgrades
- **WHEN** an existing collection is upgraded
- **THEN** its cards, images and run history are preserved and the expansion is added once.

#### Scenario: A starter card was deliberately deleted
- **WHEN** the learner restarts the application after deleting a starter card
- **THEN** the deleted card stays deleted.

### Requirement: Category selection
The learner SHALL be able to select a category before starting a training session in either direction, while the initial selection remains all cards.

#### Scenario: Select a specific topic
- **WHEN** the learner selects a category and starts a training session
- **THEN** both the list and the session contain only cards from that category.
