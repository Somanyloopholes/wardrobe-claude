---
name: track-wear
description: Log what the user wore, track which clothes are in the wash, and show unworn pieces, most-worn pieces and cost per wear. Use when the user says what they wore today or earlier, did laundry, asks what is in the wash, what they never wear, what to donate, or how much a piece has cost per wear.
license: MIT
compatibility: Needs Node 22 or newer and a shell on the user's own computer.
---

# Track wear

This works only where you have a shell on the user's own computer, such as a local Claude Code session. In a regular chat or a cloud session, say so and point them to Claude Code. Do not install anything there, because the wardrobe would not be kept.

Run every command as `node "${CLAUDE_SKILL_DIR}/../../scripts/wardrobe.mjs" <command>`, written below as `wardrobe <command>`. Each prints JSON.

## Log a wear

1. Run `wardrobe list` and match what the user described to pieces. If they named a saved outfit, use `--outfit ID`. If two pieces fit the description, ask which one. If a piece is not in the wardrobe, log the rest and offer to import it.
2. Run `wardrobe wear <id> <id> [--date 2026-01-31] [--note "team dinner"]`. It defaults to today. Work out words like "yesterday" from today's date.
3. Confirm in one line with the pieces and the date.

Logging the same pieces twice on one day counts once. To undo a mistake, run `wardrobe unwear --entry <entry id>`. The id is in the `wear` result and in `recent` in the stats.

## Laundry

- Into the wash: `wardrobe wash <ids>`, or add `--wash` to `wear` to include everything worn.
- Clean again: `wardrobe clean <ids>`, or `wardrobe clean --all` when all the laundry is done.

Do not mark pieces as in the wash unless the user says so. When they log a wear, you may offer it once for the pieces worn against the skin. Jeans, jackets and shoes do not usually go in after one wear.

## Unworn pieces and cost per wear

Run `wardrobe stats [--days 60]`.

- `idleDays` counts from the last logged wear, or from the day the piece was added if it has no wears. Say "not logged in 90 days", because an unlogged wear is invisible.
- If `enoughHistory` is false, say that the log only covers `trackedDays` days and that it is too early to call anything unworn.
- Allow for the season. A winter coat that has not been worn since spring is not a problem in August.
- For each unworn piece worth keeping, suggest one outfit that uses it (the generate-outfits skill). Suggest donating or selling only when the user is asking about clearing things out, and leave the choice to them.
- Cost per wear needs a price. Add one with `wardrobe edit <id> --json '{"price":60}'` when the user gives it. Do not guess prices.
