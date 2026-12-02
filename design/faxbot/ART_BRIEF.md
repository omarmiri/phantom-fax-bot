# Fax bot art brief (for muse.ai)

The SVG bot in this folder is a working placeholder. The final art for the bot's main UI comes from muse.ai.
The animation code stays: it draws the **live** parts (LCD text, voice bars, paper, antenna glow) on top of the
artwork at fixed anchor points. So the images must leave room for those parts. They should not paint them in.

## The character

An original haunted 1980s office fax machine, alive and floating: beige or off-white plastic chassis gone slightly
ghostly, a small green phosphor LCD on the face that works as its eyes, a keypad, one ember-orange START key, and a paper slot
across the front that is its **mouth**. A collapsible antenna with a small radar dish is tucked into the top.
Mischievous and funny, not scary. **Must not resemble any existing mascot, brand or product.**

House palette (from `.kiro/steering/design-language.md`): void background `#0d0f0c`, chassis `#1b1e19`, phosphor
green `#7cff6b`, paper `#f4f1e8`, ink `#1a1a1a`, ember `#ff5a36`.

## Images to generate

All images: same character, same camera angle (straight-on, slight 3/4 is fine), same size and position in frame,
**transparent background** (or flat `#0d0f0c` if transparency isn't offered), square 1024×1024 or larger.

| # | File name | State | What it shows |
|---|---|---|---|
| 1 | `bot-idle.png` | idle | Mouth closed, antenna retracted, calm. The base image; the other two must line up with it. |
| 2 | `bot-transmit.png` | transmitting | **Mouth wide open, yelling.** Stylised sound waves / screech arcs pour out of the mouth. Antenna down. Squinting, gleeful. |
| 3 | `bot-receive.png` | receiving | Antenna fully up, dish tilted to the sky. **Mouth open, barfing out a long curl of fax paper** that spills down and out of frame. Focused expression. |

Optional extras if they come out well: `bot-error.png` (shaking, X eyes, a puff of smoke), and a wide
`hero.png` for the README, Devpost thumbnail and video title card (bot screeching at a phone that is receiving a page).

## Leave these areas clean, because the code draws them live

- **LCD screen:** plain, glowing green, no text or eyes painted in. The app writes `TX 3/17`, `RX 5/12` and the pixel eyes there.
- **Inside the open mouth (transmit):** a dark cavity. The app draws 4 voice bars there that move with the real tones.
- **The paper (receive):** blank or very faint paper. The app prints the received page onto it row by row.
- The painted sound waves (transmit) and the paper curl (receive) can stay as art. The live parts sit on top of them.

## Prompts to paste

Base (prefix to every prompt):

> An original cartoon character: a haunted retro 1980s office fax machine that is alive and floating, slightly
> translucent ghostly glow, off-white plastic chassis, small glowing green phosphor LCD screen on its face used as
> its eyes, keypad, one orange-red start button, a wide paper slot on the front that acts as its mouth, a
> collapsible antenna with a tiny radar dish on top. Playful and mischievous, not scary. Clean vector-style
> illustration, bold outlines, soft rim light in phosphor green (#7cff6b), centered, front view, transparent
> background, no text, nothing written on the LCD.

1. **Idle:** `… mouth closed, antenna retracted into its body, calm, hovering above a faint green shadow.`
2. **Transmit:** `… mouth wide open, screeching loudly, bold stylised sound waves and zig-zag screech arcs
   bursting out of the mouth, dark empty mouth interior, eyes squeezed shut with glee, antenna retracted.`
3. **Receive:** `… antenna fully extended upward with the radar dish tilted to the sky and glowing, mouth open,
   vomiting out a long curling sheet of blank fax paper that spills downward, focused expression.`

Tips: generate the idle image first, then use it as the reference or seed image for 2 and 3 so the character
stays consistent. If the tool can't hold the position steady, crop or align afterwards: anchors are measured from
the idle image.

## Handing it back

Drop the PNGs into `design/faxbot/art/`. Then the integration is: render the state's image as the bot body;
measure the LCD, mouth-cavity and paper-exit rectangles on the idle image; and position the existing live layers
(`#fb-lcd` and eyes, `#fb-bars`, `.fb-paper` canvas, `#fb-tip`) over those rectangles. The bob, shake, state
switching and paper unroll in `faxbot.js` and `faxbot.css` carry over unchanged.
