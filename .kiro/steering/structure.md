---
inclusion: always
---

# Repository structure

```
/.kiro/              specs, steering, hooks (must be committed; never gitignore)
/docs/               CONCEPT.md, KIRO_LOG.md (build journal for the write-up), media/ (screenshots)
/design/faxbot/      reference fax bot: faxbot.js, faxbot.css, art/ (muse.ai renders + prepared layers), FAXBOT.md
/poc/                proof of concept, proven over the air. SOURCE of the files copied into src/. Never import from it.
index.html           the app's single page
/public/             served as-is: capture-worklet.js, art/*.webp, icon-512.png
/src/main.js         wires everything: tabs, pad, send, receive, inbox
/src/modem/modem.js  acoustic modem          (copy of poc/modem.js; do not edit)
/src/core/page.js    page codec              (copy of poc/page.js; only its import path changes)
/src/bot/            fax bot component       (copy of design/faxbot/faxbot.js + faxbot.css)
/src/audio/audio.js  AudioContext, mic capture, WAV encode
/src/app/            pad.js, send.js, receive.js
/src/storage/        inbox.js (IndexedDB)
/tests/              *.test.mjs, run with node --test
/.github/workflows/  pages.yml (deploy)
```

Never commit `poc/.cert/` or `poc/recordings/`.
