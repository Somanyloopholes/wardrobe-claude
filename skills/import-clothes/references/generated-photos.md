# Generated photos

These show the user wearing a piece (`--garment ID`) or a saved outfit (`--outfit ID`). An image model creates them, so they show a likeness and an approximation of the clothes, not how anything really fits. Say so when you deliver one.

## Before generating

- Use a photo of the user themselves, an adult, that they supplied for this. Do not use a photo of anyone else, or of anyone who is or may be under 18. Decline underwear, swimwear and other revealing items.
- Two things are needed: `OPENAI_API_KEY` in the settings file, and a clear photo of the user at the reference path. `wardrobe status` prints both paths. The user adds the key to the file themselves. Never ask for it in chat, print it, or read the settings file.
- Tell the user that their photo and the garment images will be sent to OpenAI, and that each photo is billed to their key. State how many photos you would make, and wait for a yes.

## Generate and check

1. `wardrobe photo --garment ID --out "<work>/ID.png"` or `wardrobe photo --outfit ID --out "<work>/ID.png"`
2. Read the result next to the garment images. `wardrobe prompt` with the same option lists the reference files.
3. Check that every garment is present with the right color, pattern, logo and closures, that the anatomy is plausible, and that the feet are in frame for an outfit.
4. If it fails, retry once with `--note "what to fix"`. Each retry is billed, so ask before a third attempt.
5. `wardrobe attach --garment ID --photo "<work>/ID.png"` once it passes. It then appears in the gallery.

## Without an API key

`wardrobe prompt --garment ID` or `--outfit ID` prints a ready prompt and the files that go with it, in order. The user can run it in any image tool they already use and give you the result, which you attach with the same `attach` command.
