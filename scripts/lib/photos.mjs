import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { outfitBoard } from "./imaging.mjs";
import { atomicJson, LIBRARY_URL, loadLibrary, loadOutfits, localPath, OUTFIT_URL, stableUuid } from "./library.mjs";

/** The user's own photo and the stand-in. Pieces from before this feature only have their own. */
export function photosOf(item) {
  return { own: item.ownImage ?? (item.placeholderImage ? null : item.image), placeholder: item.placeholderImage ?? null };
}

/** Redraw the boards of saved outfits that contain a piece whose picture changed. */
async function redrawBoards(config, library, id) {
  let redrawn = 0;
  for (const outfit of (await loadOutfits(config)).outfits) {
    if (!outfit.garmentIds.includes(id)) continue;
    const garments = outfit.garmentIds.map((entry) => library.find((item) => item.id === entry));
    if (!garments.every(Boolean)) continue;
    await writeFile(path.join(config.outfitImageDir, path.basename(outfit.board || `${OUTFIT_URL}/${outfit.id}-board.png`)), await outfitBoard(garments.map((garment) => ({ part: garment.part, file: localPath(config, garment.image) }))));
    redrawn += 1;
  }
  return redrawn;
}

async function show(config, library, item, image) {
  item.image = image;
  item.thumbnail = image;
  await atomicJson(config.libraryFile, library);
  return redrawBoards(config, library, item.id);
}

const find = (library, id) => {
  const item = library.find((entry) => entry.id === id);
  if (!item) throw new Error(`${id} is not in the wardrobe`);
  return item;
};

/** Give a piece a new picture. Its details, wears and outfits stay, and so does its other picture. */
export async function replacePhoto(config, id, bytes, { placeholder: standIn = false } = {}) {
  const library = await loadLibrary(config);
  const item = find(library, id);
  const { own, placeholder } = photosOf(item);
  const kind = standIn ? "placeholder" : "own";
  const name = `${id}-${kind}-${stableUuid(bytes).slice(0, 8)}.png`;
  await mkdir(config.importedDir, { recursive: true });
  await writeFile(path.join(config.importedDir, name), bytes);
  const url = `${LIBRARY_URL}/${name}`;
  const previous = kind === "placeholder" ? placeholder : own;
  item.ownImage = kind === "own" ? url : own;
  item.placeholderImage = kind === "placeholder" ? url : placeholder;
  const boards = await show(config, library, item, url);
  if (previous && previous !== url) await rm(localPath(config, previous), { force: true });
  return { item, boards };
}

/** Switch between the two pictures a piece already has. */
export async function usePhoto(config, id, kind) {
  if (!["own", "placeholder"].includes(kind)) throw new Error('Choose "own" or "placeholder"');
  const library = await loadLibrary(config);
  const item = find(library, id);
  const image = photosOf(item)[kind];
  if (!image) throw new Error(kind === "own" ? "There is no photo of your own for this piece" : "There is no placeholder for this piece");
  const { own, placeholder } = photosOf(item);
  item.ownImage = own;
  item.placeholderImage = placeholder;
  return { item, boards: await show(config, library, item, image) };
}

/** Every picture that belongs to a deleted piece. */
export async function removePhotos(config, id) {
  for (const name of await readdir(config.importedDir).catch(() => [])) if (name.startsWith(`${id}-`)) await rm(path.join(config.importedDir, name), { force: true });
}
