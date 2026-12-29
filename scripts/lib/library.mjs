import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const PARTS = {
  upperbody: "Tops",
  wholebody_up: "Jackets",
  wholebody: "Dresses",
  lowerbody: "Bottoms",
  accessories_up: "Accessories",
  shoes: "Shoes",
};
export const LIBRARY_URL = "/api/import/library";
export const OUTFIT_URL = "/api/import/outfit-images";
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX = /^#[0-9a-f]{6}$/i;

export async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return fallback;
    if (error instanceof SyntaxError) throw new Error(`${file} is not valid JSON: ${error.message}`);
    throw error;
  }
}

export async function atomicJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
  try {
    await rename(temporary, file);
  } catch (error) {
    if (!["EBUSY", "EXDEV", "EPERM"].includes(error.code)) throw error;
    await copyFile(temporary, file); // Windows can refuse a rename while the gallery reads the file.
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Same bytes, same id: importing twice updates a piece instead of duplicating it. */
export function stableUuid(bytes) {
  const raw = createHash("sha256").update(bytes).digest("hex").slice(0, 32).split("");
  raw[12] = "4";
  raw[16] = ((Number.parseInt(raw[16], 16) & 0x3) | 0x8).toString(16);
  const value = raw.join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

export function cleanTags(tags) {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.filter((tag) => typeof tag === "string").map((tag) => tag.trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 12);
}

/** Validate the fields a person or Claude may set. Returns a clean copy or throws. */
export function validateDetails(value, label = "item") {
  const name = typeof value.name === "string" ? value.name.trim().slice(0, 120) : "";
  if (!name) throw new Error(`${label}: name is required`);
  if (!Object.hasOwn(PARTS, value.part)) throw new Error(`${label}: part must be one of ${Object.keys(PARTS).join(", ")}`);
  if (typeof value.color !== "string" || !HEX.test(value.color)) throw new Error(`${label}: color must look like #1a2b3c`);
  const secondary = value.secondaryColor || null;
  if (secondary !== null && (typeof secondary !== "string" || !HEX.test(secondary))) throw new Error(`${label}: secondaryColor must be null or look like #1a2b3c`);
  const price = value.price === undefined || value.price === null || value.price === "" ? null : Number(value.price);
  if (price !== null && (!Number.isFinite(price) || price < 0 || price > 1e6)) throw new Error(`${label}: price must be a positive number`);
  return { name, part: value.part, color: value.color.toLowerCase(), secondaryColor: secondary?.toLowerCase() || null, tags: cleanTags(value.tags), price, inWash: value.inWash === true };
}

/** Today on this computer's clock, as YYYY-MM-DD. */
export function today(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export async function loadLibrary(config) {
  const records = await readJson(config.libraryFile, []);
  if (!Array.isArray(records)) throw new Error(`${config.libraryFile} must contain a JSON array`);
  return records;
}

export async function loadOutfits(config) {
  const value = await readJson(config.outfitsFile, { version: 1, outfits: [] });
  if (!Array.isArray(value.outfits)) throw new Error(`${config.outfitsFile} must contain an outfits array`);
  return value;
}

/** Disk path of an image the gallery serves, or null for anything outside the data folder. */
export function localPath(config, url) {
  if (typeof url !== "string") return null;
  const name = path.basename(url);
  if (url === `${LIBRARY_URL}/${name}`) return path.join(config.importedDir, name);
  if (url === `${OUTFIT_URL}/${name}`) return path.join(config.outfitImageDir, name);
  return null;
}

export function outfitKey(ids) {
  return [...ids].sort().join("|");
}

export function validateOutfit(outfit, library) {
  if (typeof outfit.id !== "string" || !SLUG.test(outfit.id)) throw new Error(`Invalid outfit id: ${outfit.id}`);
  if (typeof outfit.name !== "string" || !outfit.name.trim()) throw new Error(`${outfit.id}: name is required`);
  if (!Array.isArray(outfit.garmentIds) || !outfit.garmentIds.length) throw new Error(`${outfit.id}: garmentIds is required`);
  if (new Set(outfit.garmentIds).size !== outfit.garmentIds.length) throw new Error(`${outfit.id}: the same garment is listed twice`);
  const garments = outfit.garmentIds.map((id) => {
    const garment = library.find((item) => item.id === id);
    if (!garment) throw new Error(`${outfit.id}: ${id} is not in the wardrobe`);
    return garment;
  });
  const count = (part) => garments.filter((garment) => garment.part === part).length;
  const separates = count("upperbody") === 1 && count("lowerbody") === 1 && count("wholebody") === 0;
  const onePiece = count("wholebody") === 1 && count("upperbody") === 0 && count("lowerbody") === 0;
  if (!separates && !onePiece) throw new Error(`${outfit.id}: needs exactly one top and one bottom, or one dress`);
  if (count("wholebody_up") > 1 || count("shoes") > 1) throw new Error(`${outfit.id}: at most one jacket and one pair of shoes`);
  if (count("accessories_up") > 3) throw new Error(`${outfit.id}: at most three accessories`);
  return garments;
}
