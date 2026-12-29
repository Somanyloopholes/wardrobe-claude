---
name: generate-outfits
description: Create outfits from the clothes in the user's local wardrobe, with a visual board for each look. Use when the user asks what to wear, wants outfit ideas, combinations, a capsule, a packing list or a lookbook from clothes they already own, or asks which pieces they wear too little or are missing.
license: MIT
compatibility: Needs Node 22 or newer and a shell on the user's own computer.
---

# Generate outfits

Build outfits only from pieces that are in the user's wardrobe, and save each one with a board made from the real cutouts.

Run every command as `node "${CLAUDE_SKILL_DIR}/../../scripts/wardrobe.mjs" <command>`, written below as `wardrobe <command>`. Each prints JSON.

## 1. Know the brief

Use what the user already said. If it is missing and matters, ask one short question covering occasion and weather. Default to three outfits for "what should I wear" and say so. For a lookbook or a week of outfits, use the number they give.

## 2. Look at the wardrobe

`wardrobe list --sheets "<temporary folder>"`

Read every sheet. Style from what you see, not only from names and colors. If the wardrobe is empty, offer the import-clothes skill.

If it cannot support the number requested without near-duplicates, say what the useful maximum is and make that many.

## 3. Choose

Each outfit has one top and one bottom, or one dress, plus an optional jacket, shoes and up to three accessories. Include shoes whenever the wardrobe has a suitable pair.

- Fit the occasion and weather first. A good color match that is wrong for the temperature is a bad outfit.
- Let one piece carry the statement: a print, a bright color or a strong texture. Keep the rest quiet.
- Prefer tonal or neighboring colors, and use strong contrast on purpose.
- Balance volume: pair a loose piece with a cleaner one.
- Layer only what would physically work.
- Spread the wardrobe across outfits instead of leaning on the same easy pieces.

Be honest. If nothing in the wardrobe suits the occasion, say so and give the nearest option. Suggest buying something only when it would unlock several outfits, and name the pieces it would go with. You can judge color and shape from a photo, but not fit or fabric feel.

## 4. Save

Write a JSON file in the temporary folder:

```json
{
  "outfits": [
    {
      "id": "navy-stripe-weekend",
      "name": "Navy Stripe Weekend",
      "occasion": ["casual"],
      "garmentIds": ["import-...", "import-..."],
      "reason": "The stripe is the only pattern, and the dark trousers keep it calm.",
      "setting": "a quiet stone courtyard in soft daylight"
    }
  ]
}
```

`wardrobe outfits --file "<file>"` checks the pieces, builds a board for each outfit and adds them to the saved ones. It refuses unknown pieces and repeated combinations. Use `--replace` only when the user wants to clear all earlier outfits.

Read each board before showing it. If a combination looks wrong together, change it.

## 5. Finish

Give each outfit's name, its pieces and one line on why it works. Say that they are in the Outfits tab, and offer to open the gallery (the open-wardrobe skill).

## Optional: a photo of the user wearing an outfit

You cannot generate images. OpenAI's image model does this with the user's own key, and only when they ask. Read [the generated photo guide](../import-clothes/references/generated-photos.md) first.
