## ADDED Requirements
### Requirement: Reversible flip and self-assessment
The application SHALL flip the current card when clicked without advancing. Cross and check SHALL record unknown and known respectively and move to the next card in both modes.
#### Scenario: Repeat flip before scoring
- **WHEN** a learner clicks a card twice
- **THEN** the starting face is shown and the index has not changed
#### Scenario: Last card is scored
- **WHEN** the learner marks the last card
- **THEN** total, known, unknown and a color-coded percentage and circular chart are shown
### Requirement: Persistent dashboard
The home page SHALL have an initially collapsed animated statistics panel between creation and listing with last run, count breakdown and up to five leaders per answer type when at least five current cards have been studied.
#### Scenario: No runs
- **WHEN** the dashboard is opened before the first completed run
- **THEN** it states that there are no statistics yet
### Requirement: Card layout and images
The creation form SHALL have wide fixed-size text areas and a square photo picker with preview. Card list thumbnails SHALL occupy equal left-side squares without distortion. Training cards SHALL tilt with pointer position and reset on exit.
#### Scenario: Unsupported upload
- **WHEN** a learner uploads a file other than PNG or JPEG
- **THEN** the upload is rejected
### Requirement: Starter vocabulary
The installed app SHALL seed 100 unique IELTS words with pronunciation and English definitions, three synonyms and two masked examples once per database.
#### Scenario: Existing database
- **WHEN** the updated app opens an existing database
- **THEN** it adds the starter set without replacing existing cards or restoring deliberately deleted words on later launches
