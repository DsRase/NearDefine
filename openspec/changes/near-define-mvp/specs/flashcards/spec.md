## ADDED Requirements
### Requirement: Card creation and listing
The application SHALL accept nonblank plain text on both card faces, allow an optional supported image on the back, and persist the card in a single collection. The UI and documented HTTP API SHALL expose creation; cards created through either surface SHALL be available to the other.
#### Scenario: An agent adds a card
- **WHEN** an agent submits the two faces through the documented API
- **THEN** the new card appears in the UI and is available for either study mode
#### Scenario: A user adds a back image
- **WHEN** the user submits a card with a supported image in the form
- **THEN** the image is saved in private S3-compatible storage and remains available after restart

### Requirement: Confirmed deletion
The application SHALL allow deleting individual cards via the API and via a confirming UI action. A successful deletion SHALL remove the card from the collection and its image from storage without affecting other cards.
#### Scenario: Removing a learned card
- **WHEN** the user confirms deletion of a card with an image
- **THEN** the card and its image are unavailable after restart and the card is absent from both new training modes

### Requirement: Two study directions
The application SHALL offer front-first and back-first training from the whole collection. A session SHALL shuffle its snapshot once and visit each card once. The opposing face SHALL be revealed manually and any attached image SHALL be visible only on the back.
#### Scenario: Front-first pass
- **WHEN** a user starts front-first training
- **THEN** each card begins showing its front and exposes its back only after reveal
#### Scenario: Back-first pass
- **WHEN** a user starts back-first training
- **THEN** each card begins showing its back with any image and exposes its front only after reveal
#### Scenario: End of a pass or empty collection
- **WHEN** a session is complete or no cards exist
- **THEN** the interface shows the appropriate completion or empty state
