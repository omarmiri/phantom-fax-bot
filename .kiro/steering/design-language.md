---
inclusion: fileMatch
fileMatchPattern: "src/ui/**"
---

# Design language: "the fax machine in the attic"

A dark, haunted office. Two materials meet: a **phosphor LCD** (the machine) and **thermal paper** (the output).

## Palette
| Token | Value | Use |
|---|---|---|
| `--void` | `#0d0f0c` | page background |
| `--chassis` | `#1b1e19` | machine body and panels |
| `--phosphor` | `#7cff6b` | LCD text, active states, waterfall high end |
| `--phosphor-dim` | `#2f6b2a` | inactive LCD segments |
| `--paper` | `#f4f1e8` | thermal paper |
| `--ink` | `#1a1a1a` | printed pixels |
| `--ember` | `#ff5a36` | errors, missing-line streaks, the Send button |
| `--ghost` | `rgba(124,255,107,0.08)` | glows, missing-line overlay |

## Type
- LCD and status: a self-hosted pixel or monospace font (VT323 or similar), uppercase.
- Body: a self-hosted monospace (for example JetBrains Mono). No remote fonts.

## The star: the Phantom Fax bot
The main screen is built around the floating fax-machine character in `design/faxbot/`. Read `design/faxbot/FAXBOT.md`. Final artwork comes from muse.ai per `design/faxbot/ART_BRIEF.md` (PNGs in `design/faxbot/art/`): use the art as the body and overlay the live layers on it.
It talks (its mouth jabbers) when sending, raises a spinning radar antenna when listening, and the received page
unrolls out of its mouth. Port it as is; it is already designed and tested.

## Signature moments
- **Printing:** paper slides out of a slot at the top of the receiver panel as each line arrives, with a slight curl at the bottom edge.
- **Missing lines:** semi-transparent ember streaks that fade to ink when ECM fills them.
- **Handshake:** the LCD shows `CNG… CED… TRAINING…` in time with the real tones.
- **Waterfall:** a live spectrogram in phosphor green; the 64 data tones appear as lit columns.

## Rules
- Pixel art renders with `image-rendering: pixelated`, at whole-number scale.
- Respect `prefers-reduced-motion` (no paper slide; lines appear in place).
- Every audio state has a text equivalent in an `aria-live` region (deaf and hard-of-hearing users can still use the app).
- Minimum tap target 44 px. Works one-handed on a phone in portrait.
