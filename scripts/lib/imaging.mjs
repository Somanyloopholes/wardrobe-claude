import path from "node:path";
import { readFile } from "node:fs/promises";
import sharp from "sharp";

export const PHOTO_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".tif", ".tiff", ".avif", ".gif", ".bmp"]);

/** Upright sRGB PNG bytes from any supported photo, including iPhone HEIC. */
export async function readPhoto(input, name = "") {
  const bytes = Buffer.isBuffer(input) ? input : await readFile(input);
  const label = name || (Buffer.isBuffer(input) ? "image" : path.basename(input));
  try {
    return await sharp(bytes).rotate().toColorspace("srgb").png({ compressionLevel: 3 }).toBuffer();
  } catch (error) {
    const brand = bytes.subarray(4, 12).toString("latin1");
    if (!/^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(brand)) throw new Error(`${label}: not a readable image (${error.message})`);
    const convert = (await import("heic-convert")).default;
    const jpeg = await convert({ buffer: bytes, format: "JPEG", quality: 0.95 });
    return sharp(Buffer.from(jpeg)).rotate().toColorspace("srgb").png({ compressionLevel: 3 }).toBuffer();
  }
}

const escapeXml = (value) => String(value).replace(/[<>&"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** A copy for Claude to look at, with a 0..1000 ruler so boxes and points can be read off it. */
export async function rulerView(photo, limit = 1400) {
  const base = await sharp(photo).resize(limit, limit, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).toBuffer({ resolveWithObject: true });
  const { width, height } = base.info;
  const margin = 34;
  const parts = [];
  for (let mark = 0; mark <= 1000; mark += 100) {
    const x = margin + (mark / 1000) * width;
    const y = margin + (mark / 1000) * height;
    parts.push(`<path d="M${x} ${margin}V${margin + height}M${margin} ${y}H${margin + width}" stroke="#000" stroke-opacity=".35" stroke-width="2"/><path d="M${x} ${margin}V${margin + height}M${margin} ${y}H${margin + width}" stroke="#fff" stroke-opacity=".75" stroke-width="1"/>`);
    parts.push(`<text x="${x}" y="22" text-anchor="middle">${mark}</text><text x="${margin - 4}" y="${y + 5}" text-anchor="end">${mark}</text>`);
  }
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${width + margin * 2}" height="${height + margin * 2}" font-family="sans-serif" font-size="14" fill="#111">${parts.join("")}</svg>`;
  return sharp({ create: { width: width + margin * 2, height: height + margin * 2, channels: 3, background: "#ffffff" } })
    .composite([{ input: base.data, left: margin, top: margin }, { input: Buffer.from(overlay), left: 0, top: 0 }])
    .jpeg({ quality: 86 }).toBuffer();
}

/** Labeled grid of images. tiles: [{ image, label }] */
export async function contactSheet(tiles, { columns = 4, cell = 320, cellHeight = cell, background = "#ffffff" } = {}) {
  const label = 30;
  const rows = Math.ceil(tiles.length / columns);
  const layers = [];
  for (const [index, tile] of tiles.entries()) {
    const left = (index % columns) * cell;
    const top = Math.floor(index / columns) * (cellHeight + label);
    const image = await sharp(tile.image).resize(cell - 12, cellHeight - 12, { fit: "contain", background }).flatten({ background }).png().toBuffer();
    layers.push({ input: image, left: left + 6, top: top + 6 });
    const text = String(tile.label);
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cell}" height="${label}"><rect width="100%" height="100%" fill="#fff"/><text x="8" y="20" font-family="sans-serif" font-size="15" fill="#111">${escapeXml(text.length > 40 ? `${text.slice(0, 39)}…` : text)}</text></svg>`), left, top: top + cellHeight });
  }
  return sharp({ create: { width: columns * cell, height: rows * (cellHeight + label), channels: 3, background: "#ffffff" } }).composite(layers).jpeg({ quality: 86 }).toBuffer();
}

/** Crop and cutout side by side. The loud backdrop makes leftover background obvious. */
export async function cutoutProof(crop, garment, size = 480) {
  const options = { fit: "contain" };
  const before = await sharp(crop).resize(size, size, { ...options, background: "#ffffff" }).flatten({ background: "#ffffff" }).png().toBuffer();
  const after = await sharp(garment).resize(size, size, { ...options, background: { r: 0, g: 0, b: 0, alpha: 0 } }).flatten({ background: "#38d6d6" }).png().toBuffer();
  return sharp({ create: { width: size * 2, height: size, channels: 3, background: "#ffffff" } })
    .composite([{ input: before, left: 0, top: 0 }, { input: after, left: size, top: 0 }]).png().toBuffer();
}

/** Trim to visible pixels and center on a square transparent canvas. */
export async function frameGarment(bytes, canvas = 1024, occupancy = 0.88) {
  const trimmed = await trimAlpha(bytes);
  const target = Math.round(canvas * occupancy);
  const resized = await sharp(trimmed).resize(target, target, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  return sharp({ create: { width: canvas, height: canvas, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: resized.data, left: Math.floor((canvas - resized.info.width) / 2), top: Math.floor((canvas - resized.info.height) / 2) }])
    .png().toBuffer();
}

export async function trimAlpha(bytes) {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let minX = info.width;
  let minY = info.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < info.height; y += 1) for (let x = 0; x < info.width; x += 1) {
    if (data[(y * info.width + x) * 4 + 3] <= 12) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (maxX < 0) throw new Error("The cutout is empty");
  return sharp(data, { raw: info }).extract({ left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 }).png().toBuffer();
}

/** Flat-lay outfit board built only from real cutouts. garments: [{ part, file }] */
export async function outfitBoard(garments, size = 1200) {
  const by = (part) => garments.filter((garment) => garment.part === part);
  const placed = [];
  const place = (garment, x, y, width, height) => garment && placed.push({ garment, x, y, width, height });
  const [outer] = by("wholebody_up");
  const [top] = by("upperbody");
  const [bottom] = by("lowerbody");
  const [dress] = by("wholebody");
  const [shoes] = by("shoes");
  const extras = by("accessories_up");
  if (dress) {
    place(dress, outer ? 610 : 330, 60, outer ? 520 : 540, 1010);
    place(outer, 60, 60, 520, 640);
    place(shoes, outer ? 90 : 60, 770, outer ? 400 : 270, 340);
  } else if (outer) {
    place(outer, 60, 60, 560, 640);
    place(top, 650, 60, 490, 470);
    place(bottom, 660, 550, 470, 600);
    place(shoes, 90, 760, 400, 370);
  } else {
    place(top, 60, 70, 600, 640);
    place(bottom, 690, 90, 450, 1030);
    place(shoes, 90, 760, 400, 370);
  }
  extras.slice(0, 3).forEach((extra, index) => (dress && !outer
    ? place(extra, 900, 90 + index * 260, 240, 230)
    : place(extra, 505, 740 + index * 140, 150, 130)));
  const layers = [];
  for (const { garment, x, y, width, height } of placed) {
    const image = await sharp(await trimAlpha(await readFile(garment.file))).resize(width, height, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
    layers.push({ input: image.data, left: Math.round(x + (width - image.info.width) / 2), top: Math.round(y + (height - image.info.height) / 2) });
  }
  return sharp({ create: { width: 1200, height: 1200, channels: 3, background: "#f4f0e8" } }).composite(layers).resize(size, size).png().toBuffer();
}
