import { randomUUID } from "node:crypto";
import { atomicJson, daysBetween, isDate, loadLibrary, loadOutfits, outfitKey, readJson, today } from "./library.mjs";

export async function loadWears(config) {
  const value = await readJson(config.wearsFile, { version: 1, entries: [] });
  if (!Array.isArray(value.entries)) throw new Error(`${config.wearsFile} must contain an entries array`);
  return value;
}

export async function loadTrips(config) {
  const value = await readJson(config.tripsFile, { version: 1, trips: [] });
  if (!Array.isArray(value.trips)) throw new Error(`${config.tripsFile} must contain a trips array`);
  return value;
}

/** Record what was worn on one day. The same pieces on the same day count once. */
export async function addWear(config, { garmentIds, outfitId = null, date = today(), note = "", wash = false }) {
  if (!isDate(date)) throw new Error("date must look like 2026-01-31");
  if (daysBetween(today(), date) > 0) throw new Error("A wear can't be logged for a future date");
  const library = await loadLibrary(config);
  let ids = garmentIds;
  if (outfitId) {
    const outfit = (await loadOutfits(config)).outfits.find((entry) => entry.id === outfitId);
    if (!outfit) throw new Error(`${outfitId} is not a saved outfit`);
    ids = ids?.length ? ids : outfit.garmentIds;
  }
  if (!Array.isArray(ids) || !ids.length) throw new Error("Name at least one piece");
  ids = [...new Set(ids)];
  for (const id of ids) if (!library.some((item) => item.id === id)) throw new Error(`${id} is not in the wardrobe`);
  const log = await loadWears(config);
  const same = log.entries.find((entry) => entry.date === date && outfitKey(entry.garmentIds) === outfitKey(ids));
  const entry = same || { id: randomUUID(), date, garmentIds: ids, outfitId, note: String(note).trim().slice(0, 300) };
  if (!same) {
    log.entries.push(entry);
    log.entries.sort((a, b) => a.date.localeCompare(b.date));
    await atomicJson(config.wearsFile, log);
  }
  if (wash) {
    for (const item of library) if (ids.includes(item.id)) item.inWash = true;
    await atomicJson(config.libraryFile, library);
  }
  return { ...entry, alreadyLogged: Boolean(same) };
}

export async function removeWear(config, id) {
  const log = await loadWears(config);
  const entries = log.entries.filter((entry) => entry.id !== id);
  if (entries.length === log.entries.length) return false;
  await atomicJson(config.wearsFile, { ...log, entries });
  return true;
}

/** Days worn and last worn date for one piece. Two outfits on one day are one wear. */
export function summarize(id, log) {
  const dates = [...new Set(log.entries.filter((entry) => entry.garmentIds.includes(id)).map((entry) => entry.date))].sort();
  return { wears: dates.length, lastWorn: dates.at(-1) || null };
}

export function withHistory(items, log, on = today()) {
  const began = log.entries[0]?.date || null;
  return items.map((item) => {
    const { wears, lastWorn } = summarize(item.id, log);
    // Without a wear, count from when the piece was added: that's all we can know.
    const since = lastWorn || item.addedAt || began;
    return {
      ...item,
      inWash: Boolean(item.inWash),
      price: item.price ?? null,
      wears,
      lastWorn,
      idleDays: since ? Math.max(0, daysBetween(since, on)) : 0,
      costPerWear: item.price != null && wears ? Math.round((item.price / wears) * 100) / 100 : null,
    };
  });
}

/** What the wear log can honestly say about the wardrobe. */
export function wardrobeStats(items, log, { days = 60, on = today() } = {}) {
  const pieces = withHistory(items, log, on).map(({ id, name, part, wears, lastWorn, idleDays, inWash, price, costPerWear }) => ({ id, name, part, wears, lastWorn, idleDays, inWash, price, costPerWear }));
  const began = log.entries[0]?.date || null;
  const trackedDays = began ? daysBetween(began, on) + 1 : 0;
  const cutoff = (count) => (entry) => { const age = daysBetween(entry.date, on); return age >= 0 && age < count; };
  return {
    trackingSince: began,
    trackedDays,
    enoughHistory: trackedDays >= days,
    unwornFor: days,
    unworn: pieces.filter((piece) => piece.idleDays >= days).sort((a, b) => b.idleDays - a.idleDays),
    neverLogged: pieces.filter((piece) => !piece.wears).map(({ id, name, part, idleDays }) => ({ id, name, part, idleDays })),
    mostWorn: pieces.filter((piece) => piece.wears).sort((a, b) => b.wears - a.wears).slice(0, 5),
    costPerWear: pieces.filter((piece) => piece.costPerWear !== null).sort((a, b) => b.costPerWear - a.costPerWear),
    recent: log.entries.filter(cutoff(14)).reverse().map((entry) => ({ ...entry, names: entry.garmentIds.map((id) => items.find((item) => item.id === id)?.name || "Removed piece") })),
  };
}

/** Things worth telling the user about an outfit. None of them block it. */
export function outfitWarnings(garments, log, on = today()) {
  const warnings = garments.filter((garment) => garment.inWash).map((garment) => `${garment.name} is in the wash`);
  const key = outfitKey(garments.map((garment) => garment.id));
  const worn = log.entries.filter((entry) => outfitKey(entry.garmentIds) === key).at(-1);
  if (worn) {
    const age = daysBetween(worn.date, on);
    if (age >= 0 && age < 14) warnings.push(`same outfit worn ${age === 0 ? "today" : age === 1 ? "yesterday" : `${age} days ago`}`);
  }
  return warnings;
}

const channels = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** Owned pieces in the same category, closest color first. */
export function similarPieces(candidate, items) {
  const [r, g, b] = channels(candidate.color);
  return items.filter((item) => item.part === candidate.part).map((item) => {
    const [x, y, z] = channels(item.color);
    return { id: item.id, name: item.name, color: item.color, tags: item.tags || [], colorDistance: Math.round(Math.hypot(r - x, g - y, b - z)) };
  }).sort((one, two) => one.colorDistance - two.colorDistance);
}
