---
name: pack-trip
description: Make a packing list for a trip from clothes the user owns, based on the forecast and their plans, with outfits for each day and a checklist in the wardrobe gallery. Use when the user is travelling, asks what to pack or bring, or wants outfits for a trip, holiday, conference or weekend away.
license: MIT
compatibility: Needs Node 22 or newer and a shell on the user's own computer.
---

# Pack for a trip

This works only where you have a shell on the user's own computer, such as a local Claude Code session. In a regular chat or a cloud session, say so and point them to Claude Code. Do not install anything there, because the wardrobe would not be kept.

Run every command as `node "${CLAUDE_SKILL_DIR}/../../scripts/wardrobe.mjs" <command>`, written below as `wardrobe <command>`. Each prints JSON.

## 1. The trip

You need the place, the dates and what they will be doing. Ask for whatever is missing in one message. Ask about luggage limits or laundry only if the trip is longer than four days.

## 2. Weather

`wardrobe weather --place "City, State or Country" --start 2026-01-10 --end 2026-01-14`

Check that the place it names is the right one. Forecasts reach about two weeks ahead. For dates listed in `unavailable`, search the web for typical conditions at that time of year, say plainly that they are averages and not a forecast, and suggest checking again a few days before leaving. Do not add `--save`, which would replace the home place.

## 3. Choose

Run `wardrobe list --sheets "<temporary folder>"` and read every sheet.

- Pick a small set that mixes well. Aim for each bottom, jacket and pair of shoes to work in at least two looks. Two pairs of shoes are usually enough.
- Cover each day, plus anything dressier or sportier they mentioned.
- Wear the bulkiest jacket and shoes for travel.
- Dress for `feelsLikeLow`, rain and snow.
- If the wardrobe lacks something the trip needs, such as waterproof shoes, say so.

## 4. Save

Write a JSON file in the temporary folder:

```json
{
  "id": "denver-january",
  "name": "Denver in January",
  "place": "Denver, Colorado",
  "start": "2026-01-10",
  "end": "2026-01-12",
  "weather": "Highs near 40°F, lows near 18°F, snow likely on the 11th",
  "looks": [
    { "date": "2026-01-10", "name": "Travel day", "garmentIds": ["import-...", "import-..."] }
  ],
  "extras": ["4 pairs of socks", "4 sets of underwear", "Gloves", "Phone charger"]
}
```

Each look needs one top and one bottom, or one dress. Put everything that is not in the wardrobe in `extras`, with sensible amounts for the length of the trip.

Run `wardrobe trip --file "<file>"`, then read the sheet it returns. Saving the same id again updates the trip and keeps what is already ticked.

## 5. Finish

Give the list grouped by category, then the looks by day. Mention anything in `washFirst`. Say the checklist is in the Trips tab, and offer to open the gallery (the open-wardrobe skill).

`wardrobe trip --list` shows saved trips and `wardrobe trip --remove ID` deletes one.
