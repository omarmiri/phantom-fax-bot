# PHANTOM FAX — concept brief (Kiroween 2026, Resurrection)

> *The line is dead. Long live the line.*

**Deadline:** Fri Dec 4, 2026, 2:00 PM PT. Aim to submit by **12:00 PT**.
**Category:** Resurrection. Also enter **Best Demo**, the **Social Blitz** post and the **Bonus Blog** post.

## The one-liner

Phantom Fax brings back the fax machine without the phone line. You draw, type or photograph a page on one
device, and it **screams it through the air** to any device in earshot. The receiving device prints it line by
line on virtual thermal paper. You need no network, no account, no pairing and no app install, only a browser
tab and a speaker.

It uses fax's own pipeline: a 1-bit bitmap, **ITU-T T.4 Modified Huffman** run-length coding, HDLC-style
**CRC-16** frames and fax-style **ECM** retransmission. The difference is that a multi-tone acoustic modem
replaces the copper wire.

## Why it matters (the impact case)

Moving a document between two devices that sit next to each other still needs a network, an account, a
pairing step or a platform lock-in (AirDrop works iPhone to Mac only, and Nearby Share Android only).
Sound needs none of these:

| Who | Situation | Why sound wins |
|---|---|---|
| Disaster and outage response | Cell and internet down, phones still work | Device-to-device with zero infrastructure |
| Classrooms and meetings | Teacher sends a worksheet or a QR code to 30 devices | **One-to-many broadcast**, no sign-in, no pairing |
| Cross-platform households | iPhone to Android to Chromebook | Any browser speaks it |
| Privacy-minded users | Nothing should touch a server | Nothing leaves the room; verifiable in DevTools |
| Radio and voice channels | Walkie-talkie, ham radio, a voice note in any messenger | **The sound is the document**: save the screech as a .wav and anyone can decode it later |

The last row is the memorable hook. Anything that carries sound carries Phantom Fax.

## Why it fits Resurrection

Fax isn't just a theme here. The project re-implements the real standards (T.4 MH coding, standard and fine
resolution, CNG and CED handshake tones, ECM) and runs them on modern web audio. Judges hear the actual
handshake and watch a page print scan line by scan line. Lost frames show up as authentic fax streaks that
heal on the next ECM pass.

## Scope

### MVP (must ship)
1. Compose a page: **Draw**, **Type** (with a spooky fax cover sheet template), **Photo/Camera**.
2. Convert it to 384-px-wide 1-bit (thermal-printer width), at Standard (half vertical) or Fine resolution, with a live preview.
3. Show the airtime estimate before sending ("≈ 0:41 of screaming").
4. Transmit over the speaker: handshake, then bursts. Loop as an ECM carousel so the receiver fills any gaps.
5. Receive over the mic: live waterfall, fax-style LCD status, progressive paper printout, streaks for missing lines.
6. **Download the screech as .wav** and **decode from an audio file**, so judges can test with one device.
7. **Line test** (loopback) with a channel simulator (noise and echo sliders).
8. Inbox of received pages (IndexedDB): download PNG, print.
9. Installable PWA that runs fully offline, with zero network requests after load.

### Stretch (in priority order)
1. Print to a real 58 mm thermal printer (Web Bluetooth/WebUSB, ESC/POS; it is 384 dots wide by design).
2. Two-way ECM: the receiver sends a short NAK listing missing frames, and the sender resends only those.
3. Turbo modem mode (faster symbols), tuned on real devices.
4. Multi-page transmissions.
5. T.4 2D (Modified READ) coding for better compression.
6. **Whisper mode:** the same modem moved to about 17–20.5 kHz, nearly inaudible to adults. A sweep test showed this band
   arrives 30–38 dB above the noise floor (laptop → iPhone). Keep the audible screech as the default: it is the demo.
   Whisper pages can't survive voice-note codecs, which cut everything above about 8 kHz.

### Cut lines (decide Thu 6 PM PT)
- If over-the-air decoding is unreliable, make **Robust** the default mode, lean the demo on .wav and loopback, and record the live demo with devices close together.
- If the camera path is flaky, drop it and keep photo upload.
- Skip the thermal printer unless everything else is done by Thu night.

## Two-day plan

| When | Work | Spec |
|---|---|---|
| Wed PM | Repo, steering, specs in Kiro. Codec core plus property tests. Modulator plus channel sim. | fax-codec, acoustic-modem |
| Thu AM | Demodulator, loopback passing, first over-air test on real phones | acoustic-modem |
| Thu PM | App UI: send, receive, line test, inbox, design polish | phantom-fax-app |
| Thu night | Over-air tuning, PWA/offline, deploy, sample .wavs | all |
| Fri AM | Record video (done by 10:30), README, Kiro write-up, blog and social posts, submit by noon | — |

With **Kiro Crew**, run fax-codec and acoustic-modem as parallel agents on Wed evening. They share only
`src/core/types.ts`, which `.kiro/steering/contracts.md` defines. Start phantom-fax-app once both expose their
interfaces; it can mock them until then.

## Kiro usage plan (Technological Implementation is a judged criterion)

- **Specs:** three specs (`fax-codec`, `acoustic-modem`, `phantom-fax-app`) with EARS acceptance criteria and a
  *Correctness Properties* section that drives property-based tests.
- **Property-based testing:** fast-check round trips (bitmap → MH → bitmap, frame → bytes → frame, bytes → audio →
  noisy channel → bytes), CRC error detection and prefix-free code tables. Record any bug PBT catches for the write-up.
- **Steering:** `product.md`, `tech.md`, `structure.md`, `contracts.md` (the shared interface that keeps parallel
  agents compatible) and `design-language.md`.
- **Agent hooks** (create in Kiro's hook UI):
  1. *Core tests on save*: on save of `src/core/**` or `src/modem/**`, run `npx vitest run --reporter=dot` for the related tests.
  2. *Offline guard*: on save of `src/**`, flag any `fetch(`, `XMLHttpRequest`, `WebSocket` or remote `http(s)://`
     URL outside `vite.config.ts`. This protects the zero-network promise.
  3. *Golden screech*: on save of `src/modem/**`, regenerate `samples/*.wav` and run the decode-from-file test.
  4. *Build journal*: when an agent finishes, append one line to `docs/KIRO_LOG.md` saying what was done and with which Kiro
     feature. This becomes raw material for the write-up.
- **Kiro Crew:** codec and modem built in parallel by separate agents against `contracts.md`.
- **MCP:** a Playwright or browser MCP to smoke-test the UI and capture README screenshots.

## Demo video script (under 3:00)

| Time | Shot |
|---|---|
| 0:00 | Dark room. A phone screeches. A laptop "prints" a page line by line: *"Help, the Wi-Fi is dead."* Title card. |
| 0:15 | The problem: sharing between two devices a meter apart still needs a network, an account or pairing. Fax solved this in 1980 with a phone line. We removed the phone line. |
| 0:35 | Live: draw a note on the phone, see the airtime estimate, Send. Handshake, screech, the laptop prints. Airplane mode visible on both. |
| 1:10 | Broadcast: one phone, three receivers print at once. |
| 1:30 | "The sound is the document": send the screech as a voice note in a messenger, and it decodes on another device. Optional: over a walkie-talkie. |
| 1:50 | ECM: cover the mic, see the streaks, the next pass heals them. |
| 2:05 | How it works: one diagram (dither → T.4 MH → CRC-16 frames → 64-tone MFSK). |
| 2:25 | How Kiro built it: three specs, Crew in parallel, hooks, PBT catching a real bug. |
| 2:50 | *"The line is dead. Long live the line."* URL plus repo. |

## Submission checklist
- [ ] Public GitHub repo, **MIT LICENSE** visible in the About section
- [ ] `/.kiro` at the root and **not** in `.gitignore`
- [ ] Deployed HTTPS URL (mic access needs HTTPS): GitHub Pages, Netlify or Vercel
- [ ] `samples/` with 2–3 pre-recorded .wav screeches so judges can test with one device
- [ ] README: what it is, how to test with one device, how to test with two
- [ ] Video under 3 min on YouTube (public), with no copyrighted music
- [ ] Kiro write-up covering specs, Crew, hooks, steering, PBT and MCP (use `docs/KIRO_LOG.md`)
- [ ] Social post starting with `#KiroweenHackathon26`, and a blog post that says it was written for Kiroween 2026
- [ ] README "Prior work" section: the `poc/` modem and codec (AI-assisted, built Dec 2 during the submission period) and the muse.ai bot art. The rules require disclosing pre-existing work
- [ ] Check muse.ai's terms: you must own the art (the rules say the submission is "solely owned by the Entrant")
- [ ] Kiro visibly built the product layer: build tasks, hooks (`.kiro/hooks/`), property tests, journal rows. "Insufficient use of Kiro" can disqualify
- [ ] Keep the app live until Jan 29, 2027 (end of judging)
- [ ] Submit a draft early; the hard deadline is **Fri Dec 4, 2:00 PM PT**, with no extensions
- [ ] Social post: write it yourself (it's judged on original thoughts, not AI writing). Blog post: say it's for Kiroween 2026
