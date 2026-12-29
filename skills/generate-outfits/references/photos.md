# Photos of the user in their clothes

Neither you nor this app can make these. The user can make one by hand in an image tool. The Gemini app (gemini.google.com) generates images on its free plan for adults, within daily limits.

1. Only help with a photo of the user themselves, an adult. Do not do this for anyone else, for anyone who is or may be under 18, or for underwear, swimwear or other revealing items.
2. Run `wardrobe prompt --outfit ID` or `--garment ID`. Give the user the prompt and the list of images in order. Image 1 is a photo of themselves that they add.
3. Tell them that the photo and garment images go to whichever service they use, under its privacy terms, and that the result shows a likeness and not how the clothes really fit.
4. If they bring the result back and want it in the gallery, run `wardrobe attach --outfit ID --photo "<file>"` or the same with `--garment`.
