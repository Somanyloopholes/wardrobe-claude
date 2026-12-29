---
name: check-purchase
description: Help the user decide whether to buy a piece of clothing by comparing it with what they own and showing it in outfits made from their real wardrobe. Use when the user shares a photo or screenshot of clothes they might buy, asks "should I buy this?", or asks whether something goes with their wardrobe.
license: MIT
compatibility: Needs Node 22 or newer and a shell on the user's own computer.
---

# Check a purchase

This works only where you have a shell on the user's own computer, such as a local Claude Code session. In a regular chat or a cloud session, say so and point them to Claude Code. Do not install anything there, because the wardrobe would not be kept.

Run every command as `node "${CLAUDE_SKILL_DIR}/../../scripts/wardrobe.mjs" <command>`, written below as `wardrobe <command>`. Each prints JSON.

You need a photo or screenshot of the item saved as a file. If the user only has a link or a pasted image that you cannot open as a file, ask them to save it. If the wardrobe has fewer than about ten pieces, say that the answer will be limited.

## 1. Cut it out

1. `wardrobe prep "<image>"`
2. Write `<work>/manifest.json` with this one item, and run `wardrobe cut --work "<work>"`. The format and how to check the result are in [the import skill](../import-clothes/SKILL.md), steps 3 and 4. Add `"price"` if the user gave one.
3. A product photo on a model works with `keep` points on the item and `drop` points on skin and other clothes.

## 2. Compare

`wardrobe buy --work "<work>" --slug <slug>`

`closest` lists owned pieces in the same category by color. Color distance alone does not make a duplicate, so read the image files of the nearest ones and judge the cut, pattern and formality.

## 3. Try it with real clothes

Run `wardrobe list --sheets "<temporary folder>"` and read the sheets. Write up to four outfits in the generate-outfits format, using the id `candidate` for the new item, then run:

`wardrobe buy --work "<work>" --slug <slug> --file "<file>"`

Read every board. Count only outfits the user would plausibly wear. Do not pad the number with weak ones.

## 4. Answer

Open with a verdict: **Buy**, **Skip**, or **Only if** with the condition. Then give:

- the number of good outfits it makes, and the best one or two boards
- the closest thing they already own, and whether this really adds something
- if there is a price, the wears needed to reach a cost per wear they would be happy with

Be direct. Skip is a normal answer, and wanting it is a fair reason to buy it anyway. You cannot judge fit, fabric or quality from a photo, so say what to check: measurements, material and the return policy. The money is their decision.

Nothing is saved to the wardrobe. If they buy it, set its `status` to `accepted` in the manifest and run `wardrobe import --work "<work>"`. Otherwise delete the work folder.
