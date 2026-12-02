# Requirements Document: phantom-fax-app

> **Build decision (2026-12-02): the proven code wins.** Where this document differs from `steering/contracts.md`, `steering/tech.md` or `phantom-fax-app/tasks.md` (for example TypeScript, Preact, a Web Worker, T.4 MH, header frames), follow those files. This document records the full design and the stretch goals.

## Introduction

The app wraps the fax codec and the acoustic modem in a haunted fax machine that works in any modern browser,
on phones and laptops. It has four screens: **Send**, **Receive**, **Line Test** and **Inbox**. It is an offline
PWA that makes no network requests after load. Visual rules are in `.kiro/steering/design-language.md`.

## Requirements

### Requirement 1: Compose a page

**User Story:** As a sender, I want to make a page by drawing, typing or taking a photo, so that I can fax anything quickly from my phone.

#### Acceptance Criteria
1. THE Send screen SHALL offer four sources: **Draw**, **Type**, **Photo** (file picker with `capture` on mobile) and **Cover sheet**.
2. WHEN drawing THEN the system SHALL provide a 384-wide canvas with a pen and an eraser in two widths, undo, and clear. It SHALL work with touch, pen and mouse.
3. WHEN typing THEN the system SHALL render the text in a bundled font at a choice of 3 sizes, with word wrap at 384 px.
4. WHEN Cover sheet is chosen THEN the system SHALL render a classic fax cover (TO, FROM, RE, DATE, PAGES, a message field and a spooky header) from form fields, and SHALL also put TO, FROM and RE into the page header metadata.
5. WHILE composing THEN the system SHALL show a live 1-bit preview at true resolution (whole-number zoom), with controls for resolution (Standard or Fine) and dither (Auto, Threshold with a slider, Atkinson).
6. WHILE composing THEN the system SHALL show the frame count, the encoded size and the **airtime per pass** from `estimateAirtimeSeconds` (for example "≈ 0:41 of screaming").

### Requirement 2: Transmit

**User Story:** As a sender, I want to press Send and have nearby devices receive the page, so that I can share without any network.

#### Acceptance Criteria
1. WHEN Send is pressed THEN the system SHALL resume the AudioContext in that gesture and play the transmission through the speaker.
2. THE transmission plan SHALL be: handshake (if enabled), then for each pass, the header frame, then the line frames in order, with the header frame repeated after every 20 line frames.
3. THE system SHALL default to 2 passes and SHALL offer **Repeat until stopped** (ECM carousel) and a modem mode choice (Dual, the default, or Robust for long distances or noisy rooms).
4. WHILE transmitting THEN the system SHALL show the LCD state (`CNG`, `CED`, `TX 12/40`, `PASS 2`), progress, and the current frame highlighted on the preview. It SHALL offer Stop.
5. THE system SHALL show a one-time hint to turn the volume up and keep devices within about 1 m.
6. WHEN **Download screech** is pressed THEN the system SHALL render the same plan offline and save it as a 16-bit PCM 48 kHz mono `.wav` named `phantom-fax-<pageId>.wav`.
7. WHERE the Web Share API supports files THEN the system SHALL offer **Share screech** so the .wav can be sent as a voice note or attachment.

### Requirement 3: Receive

**User Story:** As a receiver, I want to tap Listen and watch the page print line by line, so that I know it is working and can see what is missing.

#### Acceptance Criteria
1. WHEN Listen is pressed THEN the system SHALL open the mic with echo cancellation, noise suppression and auto gain control turned off, capture with an AudioWorklet, and demodulate in a Web Worker.
2. IF mic permission is denied or unavailable THEN the system SHALL explain how to enable it and point to **Decode from file**.
3. WHILE listening THEN the system SHALL show a live waterfall spectrogram, a signal meter, and the LCD state (`LISTENING`, `HANDSHAKE`, `RX 12/40`, `PAGE COMPLETE`).
4. WHEN frames arrive THEN the system SHALL draw received lines onto a thermal-paper printout in display order, and SHALL show missing lines as ember streaks that are replaced when later passes fill them.
5. WHEN the page is complete THEN the system SHALL play a short "print done" chirp (unless muted), save it to the Inbox, and keep listening for the next page.
6. WHEN a new pageId starts while a page is incomplete, or the user stops listening, THEN the system SHALL save the partial page to the Inbox, marked incomplete.
7. WHEN **Decode from file** gets an audio file (.wav, or any format the browser's `decodeAudioData` supports, such as voice notes) THEN the system SHALL decode it with the same pipeline and print it at accelerated speed.
8. THE system SHALL show the frames received, the frames passing CRC and the mean quality, as a small "line quality" readout.

### Requirement 4: Line Test (single-device demo)

**User Story:** As a judge or a curious user with only one device, I want to watch a full transmission through a simulated room, so that I can see it work and how it copes with noise.

#### Acceptance Criteria
1. THE Line Test screen SHALL take the current composed page (or a bundled sample page), modulate it, pass it through `simulateChannel` and demodulate it in the worker.
2. THE screen SHALL offer sliders for noise (SNR 0–40 dB), echo (0–0.6) and distance (gain), plus a mode choice.
3. THE screen SHALL show the sender preview and the receiver printout side by side, animated in real time or at 4× speed, with an optional audible playback.
4. WHEN noise is raised THEN streaks SHALL appear, and repeat passes SHALL heal them, demonstrating ECM.

### Requirement 5: Inbox

**User Story:** As a receiver, I want my received faxes kept on the device, so that I can save, print or forward them.

#### Acceptance Criteria
1. THE system SHALL store received pages in IndexedDB with the bitmap, header metadata, completeness and received time.
2. THE Inbox SHALL list pages newest first, as thumbnails with FROM, RE and time.
3. WHEN a page is opened THEN the system SHALL offer Download PNG (at 2× scale, pixelated), Print (print stylesheet showing only the page), Share (Web Share where available), **Fax it forward** (loads it into Send) and Delete.

### Requirement 6: Offline, privacy, platform

**User Story:** As a privacy-minded user, I want proof that nothing leaves my device, so that I can trust it.

#### Acceptance Criteria
1. THE app SHALL be an installable PWA that works fully offline after the first load.
2. THE app SHALL make no network requests after load. It SHALL show a "0 bytes sent over the network" badge backed by the Resource Timing API.
3. THE app SHALL work in current Chrome (Android and desktop), Safari (iOS and macOS) and Firefox.
4. THE app SHALL be served over HTTPS from a static host.

### Requirement 7: Accessibility and theme

**User Story:** As any user, including deaf, hard-of-hearing and keyboard users, I want to use every feature, so that the product is inclusive.

#### Acceptance Criteria
1. THE system SHALL announce every LCD state change in an `aria-live="polite"` region.
2. THE system SHALL be fully keyboard operable, with visible focus.
3. WHEN `prefers-reduced-motion` is set THEN the system SHALL disable the paper slide and waterfall scrolling animations.
4. THE system SHALL meet WCAG AA contrast for all text.
5. THE visual design SHALL follow `design-language.md`.

### Requirement 9: The Phantom Fax bot

**User Story:** As any user, I want a living fax-machine character that shows me what the app is doing, so that sending and receiving feel magical and are obvious at a glance.

#### Acceptance Criteria
1. THE main screen SHALL show the fax bot from `design/faxbot/` (component, CSS and spec in `FAXBOT.md`), ported to Preact without changing its look or behaviour.
2. WHILE transmitting THEN the bot SHALL jabber its mouth with the playback loudness and show the live data tones as its voice bars.
3. WHILE listening THEN the bot SHALL raise its antenna and spin its dish, with the tip and incoming arcs following the mic level.
4. WHEN frames arrive THEN the received page SHALL unroll out of the bot's mouth, row by row, with ember streaks for missing rows, and the antenna tip SHALL flash on each good frame.
5. WHEN a frame fails CRC THEN the bot SHALL flinch (`x x` eyes and a shake). WHEN a page completes THEN it SHALL show `^ ^` eyes and tear off the paper.
6. WHEN the user taps the paper THEN the system SHALL open the page full size.
7. THE bot SHALL respect `prefers-reduced-motion` as described in `FAXBOT.md`.

### Requirement 8: Judge-ready repo

**User Story:** As a hackathon judge, I want to test the project in minutes, so that I can score it fairly.

#### Acceptance Criteria
1. THE repo SHALL include `samples/*.wav` (at least 3: a cover sheet, a drawing and a noisy recording) that decode with **Decode from file**.
2. THE README SHALL explain: what it is, a 60-second single-device test (Line Test or a sample .wav), a two-device test, how it works (with a diagram), and how Kiro was used.
3. THE repo SHALL contain an MIT LICENSE and the committed `/.kiro` directory.
