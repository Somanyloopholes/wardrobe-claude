---
name: open-wardrobe
description: Open the user's local wardrobe gallery in the browser, or report what is in it and how it is set up. Use when the user wants to open, see, browse or edit their wardrobe or closet gallery, or needs help with its setup, storage folder, API keys or reference photo.
license: MIT
compatibility: Needs Node 22 or newer and a shell on the user's own computer.
---

# Open wardrobe

1. Run `node "${CLAUDE_SKILL_DIR}/../../scripts/wardrobe.mjs" status`. If `dependenciesInstalled` is false, say so and run `installCommand`.
2. Start the gallery as a background command: `npm run dev --prefix "${CLAUDE_SKILL_DIR}/../.."`
3. Read its output for the address, usually http://127.0.0.1:5173. The port changes if that one is busy. Give the user the address, and say the gallery stops when this session ends.

If a gallery is already running, give its address instead of starting another.

## What the gallery does

- Browse and filter pieces, edit names, categories, colors and tags, and delete pieces.
- See saved outfits in the Outfits tab.
- Drop or paste photos. Without an API key they wait in the inbox, and the import-clothes skill catalogs them. With a key, the gallery catalogs them itself.

## Settings

Everything personal is in the folder `status` reports as `dataFolder`, by default `~/Wardrobe`. Optional settings go in its `.env` file, which the user edits themselves. Never ask for a key in chat, and never print or read that file.

| Setting | Purpose |
| --- | --- |
| `ANTHROPIC_API_KEY` | Lets the gallery catalog dropped photos with Claude, billed to that key |
| `OPENAI_API_KEY` | Generated photos of the user. Also catalogs dropped photos if there is no Anthropic key |
| `WARDROBE_CUTOUTS=openai` | Has OpenAI redraw each garment instead of cutting it out locally |
| `WARDROBE_MODEL_REFERENCE` | Path to the user's reference photo, by default `model-reference.png` in the data folder |

The skills need none of these.
