---
name: generate-outfits
description: Create outfits from the clothes in the user's local wardrobe, suited to the weather and occasion, with a visual board for each look. Use when the user asks what to wear today or on a date, wants outfit ideas, combinations, a week of outfits, a capsule or a lookbook from clothes they already own.
license: MIT
compatibility: Needs Node 22 or newer and a shell on the user's own computer.
---

# Generate outfits

This works only where you have a shell on the user's own computer, such as a local Claude Code session. In a regular chat or a cloud session, say so and point them to Claude Code. Do not install anything there, because the wardrobe would not be kept.

Build outfits only from pieces that are in the user's wardrobe, and save each one with a board made from the real cutouts.

Run every command as `node "${CLAUDE_SKILL_DIR}/../../scripts/wardrobe.mjs" <command>`, written below as `wardrobe <command>`. Each prints JSON.

## 1. Know the brief

Use what the user already said. If the occasion is missing and matters, ask one short question. Default to three outfits for "what should I wear" and say so. For a lookbook or a week of outfits, use the number they give.

**Weather.** For anything they will wear on a real day, run `wardrobe weather`, with `--start` and `--end` for other days. It uses the saved home place. If none is saved, ask for their city once and run `wardrobe weather --place "City, State or Country" --save`. Check that the place it names is the right one. Skip this if the user gave the weather, is staying in, or wants a lookbook. If the lookup fails, search the web or ask, and never guess the temperature.

Dress for `feelsLikeLow` and `feelsLikeHigh`, not only the high. Choose shoes for rain, snow or ice.

## 2. Look at the wardrobe

Run `wardrobe list --sheets "<temporary folder>"`, `wardrobe stats` and `wardrobe style`.

`style` holds what the user has told you they like and dislike. Follow it over the general rules below. If it is empty and they have at least ten pieces, ask one question before the first outfits: how they like to dress, and anything they never want suggested. Save each answer as its own short note with `wardrobe style --add "..."`.

Read every sheet. Style from what you see, not only from names and colors. A piece with `photo: "placeholder"` is a drawing, so rely on its type, color and tags, and don't comment on its fit or texture. If the wardrobe is empty, offer the import-clothes skill.

- Leave out pieces with `inWash: true` when the outfit is for today or tomorrow, unless the user says they will be ready.
- `recent` in the stats holds the last 14 days. Do not repeat a whole outfit from it, and rotate shirts and other visible pieces. Jeans, plain shoes and coats can repeat.
- When two pieces work equally well, pick the one with more `idleDays`.

If the wardrobe cannot support the number requested without near-duplicates, say what the useful maximum is and make that many.

## 3. Choose

Each outfit has one top and one bottom, or one dress, plus an optional jacket, shoes and up to three accessories. Include shoes whenever the wardrobe has a suitable pair.

- Fit the occasion and weather first. A good color match that is wrong for the temperature is a bad outfit.
- Let one piece carry the statement: a print, a bright color or a strong texture. Keep the rest quiet.
- Prefer tonal or neighboring colors, and use strong contrast on purpose.
- Balance volume: pair a loose piece with a cleaner one.
- Layer only what would physically work.
- Spread the wardrobe across outfits instead of leaning on the same easy pieces.

Then judge like a stylist, not a matcher:

- Name the look in your head first, such as "relaxed workwear" or "clean monochrome", and pick every piece to serve it. Drop any piece you cannot justify.
- Keep dressiness level. Running shoes under tailored trousers need a reason.
- Repeat a color once somewhere else in the outfit, such as shoes that pick up the jacket.
- Check that the shoes suit the trouser shape, and that the jacket suits the top beneath it.
- Make the options differ in mood and shape, not only in the color of the shirt.

Be honest. If nothing in the wardrobe suits the occasion, say so and give the nearest option. Suggest buying something only when it would unlock several outfits, and name the pieces it would go with. You can judge color and shape from a photo, but not fit or fabric feel.

## 4. Draft, reject, save

Draft about twice as many outfits as you will show. Write a JSON file in the temporary folder:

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

Run `wardrobe outfits --file "<file>" --draft "<temporary folder>"`. It builds the boards and saves nothing. Read every board and ask whether the user would really leave the house in it. Reject any that are only acceptable, that clash, or that look like another one. Replace rejects, or show fewer.

Put only the winners in the file, then run `wardrobe outfits --file "<file>"`. It checks the pieces, builds a board for each outfit and adds them to the saved ones. It refuses unknown pieces and repeated combinations. Use `--replace` only when the user wants to clear all earlier outfits.

Pass on anything in `warnings`, such as a piece in the wash.

## 5. Finish

Give each outfit's name, its pieces and one line on why it works, with the weather it was chosen for. Say that they are in the Outfits tab, and offer to open the gallery (the open-wardrobe skill). Mention once that they can say "I wore the first one" to log it.

## 6. Learn

When the user reacts to an outfit, save the lasting part with `wardrobe style --add "..."`, in their words: "no brown shoes with black jeans", "prefers looser fits". If the reason isn't clear, ask what was off. Don't save a reaction to one day's weather or event. When they change their mind, run `wardrobe style --remove <id>`. Then offer a better version of the outfit they disliked.
