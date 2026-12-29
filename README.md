# Wardrobe for Claude

> **A Claude fork of [tandpfun/wardrobe](https://github.com/tandpfun/wardrobe).** The original uses Codex and OpenAI. This version uses Claude, makes cutouts on your computer, and needs no API key.

Give Claude photos of your clothes. It finds each piece, cuts it out, and builds a visual wardrobe on your own computer. Then ask what to wear, what to pack, or whether to buy something, and it answers from the clothes you own.

![Wardrobe gallery](docs/screenshots/gallery.png)

![Outfits made from the wardrobe](docs/screenshots/outfits.png)

## Install

You need [Claude Code](https://code.claude.com/docs) and Node 22 or newer. In Claude Code, run:

```text
/plugin install wardrobe --marketplace Somanyloopholes/wardrobe-claude
```

Then try:

```text
Import the clothes in ~/Pictures/closet
What should I wear to a smart casual dinner tonight?
I wore the first one. Put the shirt in the wash.
Pack for three days in Denver, January 10 to 12
Should I buy this? ~/Downloads/jacket.png
Add these without photos: black belt, navy cap, grey hoodie, olive chinos
My grey tee looks wrinkled. Use a placeholder
What haven't I worn in two months?
Open my wardrobe
```

The first import installs the app's dependencies (about 500 MB) and downloads the cutout models (about 110 MB). No API key is needed.

## What it does

| Skill | What you get |
| --- | --- |
| `import-clothes` | Each garment found, cut out, named, tagged and checked by Claude |
| `use-placeholder` | A drawn stand-in in the right type and color, for clothes you'd rather not photograph or whose photos look bad |
| `generate-outfits` | Outfits for the weather and occasion, without recent repeats or anything in the wash, each with a board of your real pieces |
| `track-wear` | A wear log, laundry status, unworn pieces and cost per wear |
| `pack-trip` | A packing list and daily looks from the trip's forecast, with a checklist |
| `check-purchase` | A buy, skip or only-if verdict, with the new piece shown in outfits you could really wear |
| `open-wardrobe` | A local gallery to browse, edit and drop new photos into |

![Packing list](docs/screenshots/trips.png)

It reads JPEG, PNG, WebP, HEIC, TIFF and AVIF. Clothes can be laid flat, on a hanger, or worn.

### Test it with 7 pieces first

Photograph three tops or jackets, two bottoms and two pairs of shoes. Skip socks, underwear and sleepwear. If the cutouts look right and you'd wear the outfits, do the rest.

### For the best cutouts

- Lay each piece flat on a plain surface that contrasts with it, in daylight.
- Keep the whole piece in the frame.
- Photos of clothes being worn work, but anything hidden by an arm or another layer will be missing.

### Don't want to photograph everything?

List your clothes in plain words and Claude adds each one with a drawing in the right type and color. Any color works, and each part can have its own: sleeves, collar, pockets, soles, laces and more. Change a color in the gallery and the drawing updates. The same works for a piece whose photo is wrinkled or badly cut out. Your own photo is always kept, and you can switch between the two in the gallery. When you photograph a piece later, it replaces the drawing and keeps its history.

![Placeholders](docs/screenshots/placeholders.jpg)

## Photos of you wearing your clothes

This app doesn't generate images. If you want one, ask Claude for a photo prompt for an outfit. You can use it in an image tool such as the Gemini app, which has a free plan with daily limits, and Claude can attach the result.

## Privacy and cost

- Your photos, cutouts and wardrobe are stored in `~/Wardrobe`. The gallery is only reachable from your own computer.
- Cutouts are made on your computer.
- Claude has to look at your photos to catalog them, so they are sent to Anthropic as part of your Claude session and count toward your plan.
- For weather, your city or its coordinates go to [Open-Meteo](https://open-meteo.com), which is free for non-commercial use.
- An Anthropic API key is optional. Put one in `~/Wardrobe/.env` and the gallery can catalog dropped photos by itself, billed to that key. A key set in your shell is ignored.
- There is no tracking, no account and no server of ours. See the [privacy policy](PRIVACY.md).

See [`.env.example`](.env.example) for every setting.

## Help

- **"Dependencies are not installed":** ask Claude to run the install command from `wardrobe status`.
- **A cutout is wrong:** tell Claude what is missing or left over, and it cuts the piece again. You can also use a placeholder.
- **The gallery won't open:** ask Claude to open your wardrobe again. It stops when the session ends.

For bugs, questions and security problems, [open an issue](https://github.com/Somanyloopholes/wardrobe-claude/issues). Leave out personal photos and keys.

## Develop

```bash
git clone https://github.com/Somanyloopholes/wardrobe-claude.git
cd wardrobe-claude
npm install
npm run check
claude --plugin-dir .
```

## Credits

This is a fork of [tandpfun/wardrobe](https://github.com/tandpfun/wardrobe), which created the gallery, the import flow and the original Codex skills. This version adds the Claude skills, local cutouts, outfit boards, HEIC support, the wear log, laundry status, weather, packing lists, purchase checks and placeholders, and removes image generation. It isn't affiliated with Anthropic or OpenAI.

Cutouts use [Segment Anything](https://github.com/facebookresearch/segment-anything) and [IS-Net](https://github.com/xuebinqin/DIS), both Apache 2.0, in the ONNX format published by [rembg](https://github.com/danielgatis/rembg). Weather data is from [Open-Meteo](https://open-meteo.com), CC BY 4.0. The models are downloaded on first use and checked against a fixed checksum. The clothes in the screenshots come from the [clothing dataset](https://github.com/alexeygrigorev/clothing-dataset-small), which is free for any use.

[MIT](LICENSE)
