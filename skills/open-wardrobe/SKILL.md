---
name: open-wardrobe
description: Open the user's local wardrobe gallery in the browser, or report what is in it and how it is set up. Use when the user wants to open, see, browse or edit their wardrobe or closet gallery, or needs help with its setup, storage folder or settings.
license: MIT
compatibility: Needs Node 22 or newer and a shell on the user's own computer.
---

# Open wardrobe

This works only where you have a shell on the user's own computer, such as a local Claude Code session. In a regular chat or a cloud session, say so and point them to Claude Code. Do not install anything there, because the wardrobe would not be kept.

1. Run `node "${CLAUDE_SKILL_DIR}/../../scripts/wardrobe.mjs" status`. If `dependenciesInstalled` is false, say so and run `installCommand`.
2. Start the gallery as a background command: `npm run dev --prefix "${CLAUDE_SKILL_DIR}/../.."`
3. Read its output for the address, usually http://127.0.0.1:5173. The port changes if that one is busy. Give the user the address, and say the gallery stops when this session ends.

If a gallery is already running, give its address instead of starting another.

## What the gallery does

- Browse and filter pieces, edit names, categories, colors and tags, and delete pieces.
- Switch a piece between the user's own photo and a placeholder, and filter to the pieces that still use one.
- See saved outfits in the Outfits tab, and packing lists to tick off in the Trips tab.
- Log a wear, put pieces in the wash, and filter by what is in the wash or not worn in 60 days.
- Drop or paste photos. They wait in the inbox until the import-clothes skill catalogs them. With an Anthropic API key, the gallery catalogs them itself.

## Settings

Everything personal is in the folder `status` reports as `dataFolder`, by default `~/Wardrobe`. Optional settings go in its `.env` file, which the user edits themselves. Never ask for a key in chat, and never print or read that file.

| Setting | Purpose |
| --- | --- |
| `ANTHROPIC_API_KEY` | Lets the gallery catalog dropped photos with Claude, billed to that key |
| `WARDROBE_DATA_DIR` | A different data folder. Set it in the shell environment, not in this file |

The skills need neither. The home place used for weather is in `place.json` in the data folder.
