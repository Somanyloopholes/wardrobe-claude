# Wardrobe for Claude

> **A Claude fork of [tandpfun/wardrobe](https://github.com/tandpfun/wardrobe).** The original uses Codex and OpenAI. This version uses Claude, makes cutouts on your computer, and needs no API key for its core features.

Give Claude photos of your clothes. It finds each piece, cuts it out, and builds a visual wardrobe on your own computer. Then ask what to wear, and it makes outfits only from what you own.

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
What should I wear to a smart casual dinner? It's 25°F out.
Open my wardrobe
```

The first import installs the app's dependencies (about 500 MB) and downloads the cutout models (about 110 MB). No API key is needed.

## What it does

| Skill | What you get |
| --- | --- |
| `import-clothes` | Each garment found, cut out, named, tagged and checked by Claude |
| `generate-outfits` | Outfits for an occasion, a week or a trip, each with a board of your real pieces |
| `open-wardrobe` | A local gallery to browse, edit and drop new photos into |

It reads JPEG, PNG, WebP, HEIC, TIFF and AVIF. Clothes can be laid flat, on a hanger, or worn.

### For the best cutouts

- Lay each piece flat on a plain surface that contrasts with it, in daylight.
- Keep the whole piece in the frame.
- Photos of clothes being worn work, but anything hidden by an arm or another layer will be missing.

## Optional: photos of you wearing your clothes

Claude can't create images, so this part uses OpenAI's image model with your own API key. Put both of these in your data folder, `~/Wardrobe`:

1. A `.env` file containing `OPENAI_API_KEY=...`
2. A clear photo of yourself, saved as `model-reference.png`

Then ask Claude for a photo of an outfit. These photos are an approximation and don't show how something really fits. Only use a photo of yourself.

Without a key, Claude can give you a ready prompt to run in another image tool, and then attach the result.

## Privacy and cost

- Your photos, cutouts and wardrobe are stored in `~/Wardrobe`. The gallery is only reachable from your own computer.
- Cutouts are made on your computer.
- Claude has to look at your photos to catalog them, so they are sent to Anthropic as part of your Claude session and count toward your plan.
- If you add an API key, photos you drop into the gallery go to that provider and are billed to the key. Generated photos send your reference photo and garment images to OpenAI.

See [`.env.example`](.env.example) for every setting.

## Develop

```bash
git clone https://github.com/Somanyloopholes/wardrobe-claude.git
cd wardrobe-claude
npm install
npm run check
claude --plugin-dir .
```

## Credits

This is a fork of [tandpfun/wardrobe](https://github.com/tandpfun/wardrobe), which created the gallery, the import flow and the original Codex skills. This version adds Claude skills, local cutouts, outfit boards, HEIC support and an outfits view. It isn't affiliated with Anthropic or OpenAI.

Cutouts use [Segment Anything](https://github.com/facebookresearch/segment-anything) and [IS-Net](https://github.com/xuebinqin/DIS), both Apache 2.0, in the ONNX format published by [rembg](https://github.com/danielgatis/rembg). They are downloaded on first use and checked against a fixed checksum. The clothes in the screenshots come from the [clothing dataset](https://github.com/alexeygrigorev/clothing-dataset-small), which is free for any use.

[MIT](LICENSE)
