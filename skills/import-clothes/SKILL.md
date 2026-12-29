---
name: import-clothes
description: Catalog clothes from photos into a local visual wardrobe. Finds each garment, cuts it out on a transparent background, names and tags it, and adds it to the gallery. Use when the user wants to add, import, scan, digitize or catalog their clothes, closet or wardrobe from photos or a folder, import their wardrobe inbox, or fix the details of a saved piece.
license: MIT
compatibility: Needs Node 22 or newer and a shell on the user's own computer.
---

# Import clothes

This works only where you have a shell on the user's own computer, such as a local Claude Code session. In a regular chat or a cloud session, say so and point them to Claude Code. Do not install anything there, because the wardrobe would not be kept.

Turn photos of clothes (laid flat, on a hanger, or worn) into clean cutouts in the user's local wardrobe.

Run every command as `node "${CLAUDE_SKILL_DIR}/../../scripts/wardrobe.mjs" <command>`, written below as `wardrobe <command>`. Each prints JSON.

## 1. Check setup

Run `wardrobe status`.

- If `dependenciesInstalled` is false, tell the user you are installing the app's dependencies, then run `installCommand`.
- If `cutoutModelsDownloaded` is false, say that the first cutout downloads about 110 MB of models, once.
- If the user gave no photos and `inboxPhotos` is above zero, use the inbox. Otherwise ask for a folder or photos.

If this is their first import, suggest starting with about 7 pieces, such as three tops, two bottoms and two pairs of shoes, so they can judge the cutouts and the outfits before doing the whole closet.

## 2. Prepare the photos

`wardrobe prep "<folder or photos>"`, or `wardrobe prep --inbox`. Originals are never changed. JPEG, PNG, WebP, HEIC, TIFF and AVIF work.

Keep the `work` path it prints. Report anything in `skipped`.

If the user would rather not photograph some clothes, use the use-placeholder skill for those.

If a photo is of a piece that is already saved as a placeholder, cut it out and use `wardrobe replace <id> --work "<work>" --slug <slug>` in place of `import`, so its history stays.

## 3. Look and list

Read every image in `sheets` for an overview, then read each photo's `view`. The view has a 0 to 1000 ruler along the top and left with gridlines every 100. All coordinates use that scale, where 1000 is the full width or the full height.

List each physical item once. If two photos clearly show the same item, use the better photo. If you cannot tell whether two similar items are the same one, ask.

Write `<work>/manifest.json`:

```json
{
  "items": [
    {
      "slug": "striped-crew-tee",
      "name": "Striped Crew Tee",
      "part": "upperbody",
      "color": "#efe3cc",
      "secondaryColor": "#3b2a30",
      "tags": ["striped", "short sleeve"],
      "photo": "p001",
      "box": { "x": 40, "y": 90, "width": 900, "height": 850 },
      "keep": [[450, 300], [450, 340], [450, 700]],
      "drop": [],
      "status": "cut"
    }
  ]
}
```

- `part`: `upperbody` tops, `wholebody_up` jackets and coats, `wholebody` dresses and jumpsuits, `lowerbody` trousers, shorts and skirts, `shoes`, `accessories_up` everything else. A pair of shoes is one item. Caps, beanies, belts, scarves, bags, ties, watches and jewelry are all `accessories_up`.
- `box`: all of the item with a little room, never cutting into it.
- `keep`: 2 to 4 points on the item's own fabric, spread out. For stripes, prints or graphics, put points on both the background color and the print. For shoes, one or more on each shoe.
- `drop`: points on things inside or beside the box that are not the item: skin, hands, a hanger, an inner shirt, another garment.
- `color`, `secondaryColor`: what you see, as hex. Use `null` when there is no distinct second color.
- `tags`: a few visible details. Do not guess brand, fabric or size. Read a logo only if it is legible.

Skip underwear, socks, sleepwear and anything the user would not expect in a closet gallery unless they ask for it.

## 4. Cut out and check

`wardrobe cut --work "<work>"`

Read every sheet it returns. Each pair shows the photo crop on the left and the cutout on bright cyan on the right. Cyan showing inside the garment means a piece is missing. Anything that is not the garment means leftovers.

Fix failures by editing that item, then rerun with `--only slug-a,slug-b`:

| Problem | Fix |
| --- | --- |
| Part missing | Add a `keep` point on the missing part |
| Skin, hanger or another garment included | Add a `drop` point on it |
| Cut off at an edge | Enlarge `box` |
| Edges ragged on a plain item photographed alone | Set `"method": "flat"` |
| Still wrong after three tries | Set `"status": "hold"` |

Clothes worn on a body keep that shape, and whatever an arm, hair or another layer covers is genuinely missing. Never present a cutout with a missing part as complete. Put it on hold and suggest a photo of the item laid flat on a plain surface that contrasts with it, or offer a placeholder (the use-placeholder skill).

Set `"status": "accepted"` only on items you have looked at and that pass.

If a piece is badly wrinkled, save it as it is and offer a placeholder in one line at the end (the use-placeholder skill).

## 5. Save

Tell the user the names you are about to add. If they already asked for the import, go ahead without another question. Then run `wardrobe import --work "<work>"`.

Importing the same cutout twice updates it rather than duplicating it. After a photo is re-cut, the result counts as a new piece, so check the wardrobe with `wardrobe list` before re-importing something that is already there.

## 6. Finish

Say how many pieces were added, name anything on hold and what photo would fix it, and offer to open the gallery (the open-wardrobe skill). Delete the work folder after a successful import, unless items are on hold.

To correct a saved piece or add what it cost: `wardrobe edit <id> --json '{"name":"Navy Overshirt","part":"wholebody_up","price":60}'`.
