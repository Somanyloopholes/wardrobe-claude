---
name: use-placeholder
description: Add clothes to the wardrobe without photos, or stand in for a bad photo, using a generic drawing in the right type and color. Use when the user doesn't want to photograph something, lists or describes clothes, caps, belts, shoes or other pieces to add, or says a piece's picture is wrinkled, ugly, dark or badly cut out.
license: MIT
compatibility: Needs Node 22 or newer and a shell on the user's own computer.
---

# Use a placeholder

This works only where you have a shell on the user's own computer, such as a local Claude Code session. In a regular chat or a cloud session, say so and point them to Claude Code. Do not install anything there, because the wardrobe would not be kept.

Run every command as `node "${CLAUDE_SKILL_DIR}/../../scripts/wardrobe.mjs" <command>`, written below as `wardrobe <command>`. Each prints JSON.

A placeholder is a drawing that shows the type and color of a piece, and does not claim to be the real thing. It works everywhere a photo does: outfits, packing, laundry and wear tracking.

## 1. Know the pieces

- **New pieces:** the user's words are enough. "Black belt, navy cap, two white tees" is four items. Fill in ordinary details yourself, and ask only when the color is missing. Ask about everything unclear in one message.
- **A bad picture:** run `wardrobe list` to find the piece, and read its image file to get the color and style right.

## 2. Choose the drawing

`wardrobe placeholder --styles` lists the styles for each category with the parts that can be colored, and the patterns. Pick the closest one, such as `trucker-jacket` for a denim or corduroy jacket, `hooded-jacket` for a shell, `chelsea` for a pull-on boot, or `trousers` for chinos. If nothing is close, use the nearest shape and put the real type in the name.

Use the real shade and not a pure color: navy is about `#1f2a44`, washed black `#2b2b2e`, olive `#565b3c`, off-white `#ece7db`, mid-blue denim `#4a739f`. Any hex color works.

`color` covers the whole piece. Use `colors` for each part that differs, as many as the piece has, and leave out parts that match. A raglan tee is `"colors": { "sleeves": "#1f2a44", "collar": "#1f2a44" }`. When you have a photo, read the colors of the parts from it. `secondaryColor` is the second color of `stripes` and `check`. On solid pieces it is the most noticeable other color, and `colors` decides where it goes.

## 3. Add them

Write a JSON file in a temporary folder:

```json
{
  "items": [
    { "name": "Navy Cap", "part": "accessories_up", "style": "cap", "color": "#1f2a44", "tags": ["cotton"] },
    { "name": "Striped Tee", "part": "upperbody", "style": "t-shirt", "color": "#ece7db", "secondaryColor": "#1f2a44", "pattern": "stripes" },
    { "name": "Teal Runners", "part": "shoes", "style": "sneaker", "color": "#2f5d5b", "secondaryColor": "#f0ab84", "colors": { "panels": "#f0ab84", "toe": "#f0ab84", "stripe": "#2a44a8", "sole": "#e6dfcc" } },
    { "id": "import-...", "style": "henley", "color": "#2b2b2e" }
  ]
}
```

An entry with an `id` gives that saved piece a placeholder and keeps its details, wears and outfits. An entry without one adds a new piece. Give tags only for things the user told you.

To change a placeholder, give its `id` and only what is different, such as `{ "id": "import-...", "colors": { "sleeves": "#ffffff" } }`. Other part colors stay, and `null` clears one. Changing a piece's main color with `wardrobe edit` or in the gallery redraws it by itself.

Check `wardrobe list` first so that you don't add a piece twice, then run `wardrobe placeholder --file "<file>"`. Nothing changes if any entry is wrong. Read the sheet it returns and fix any drawing that looks off by running it again with the piece's `id`.

## 4. Finish

Say what was added or changed. Mention once that a photo can replace a placeholder at any time and that the piece keeps its history.

- The gallery has a color picker for each part of a placeholder.
- Back to the user's own photo: `wardrobe use-photo <id> own`, or the button in the gallery. It is always kept.
- The user has a generic picture they would rather use: `wardrobe prep "<file>"`, then cut it out as in [the import skill](../import-clothes/SKILL.md), then `wardrobe replace <id> --work "<work>" --slug <slug> --as-placeholder`.
- They photographed it: do the same without `--as-placeholder`.

Do not search the web or shops for pictures.
