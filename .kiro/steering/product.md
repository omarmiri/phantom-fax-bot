---
inclusion: always
---

# Product: Phantom Fax

Phantom Fax is a browser app that resurrects the fax machine without the phone line. It sends a one-page
1-bit document from one device to any device in earshot **as sound**, using real fax standards (ITU-T T.4
Modified Huffman, CRC-16 frames, ECM-style retransmission) over a multi-tone acoustic modem.

It is a Kiroween 2026 hackathon entry in the **Resurrection** category. The deadline is Fri Dec 4, 2026, 2:00 PM PT,
so prefer working and demo-able over complete.

## Promises the product makes (never break these)
- **Zero network after load.** No fetch, XHR, WebSocket, analytics or remote fonts. Everything is bundled and works offline as a PWA.
- **No accounts, no pairing.** Any listening device can receive. Transmission is one-to-many.
- **The sound is the document.** A recorded .wav of a transmission must decode exactly like a live one.
- **Honest failure.** Missing data shows as visible streaks, never as silently wrong pixels. A frame that fails CRC is discarded.

## Audience and use cases
Device-to-device sharing when there is no network (outages, disaster response), one-to-many in rooms
(classrooms, meetups), cross-platform households, privacy-minded users, and voice or radio channels (voice notes, walkie-talkies).

## Tone
Spooky, deadpan, retro. The fax machine is a ghost that came back. Copy is short. Example: "Listening for the dead…", "≈ 0:41 of screaming".
