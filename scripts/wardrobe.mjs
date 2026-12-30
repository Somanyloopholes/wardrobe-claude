#!/usr/bin/env node
// Command line used by the Claude skills. Prints JSON on stdout, progress on stderr.
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { APP_ROOT, loadConfig } from "./lib/config.mjs";
import * as history from "./lib/history.mjs";
import * as store from "./lib/library.mjs";
import { findPlace, forecast, savePlace, savedPlace } from "./lib/weather.mjs";

const HELP = `wardrobe <command>

  status                                 What is installed, configured and saved
  prep <folder|photo...> | --inbox       Ready photos for cataloging; prints the work folder
  cut --work DIR [--only a,b]            Cut out manifest items marked "cut"
  import --work DIR [--dry-run]          Save accepted items to the wardrobe
  placeholder --file FILE | --styles     Draw stand-ins for new or saved pieces
  replace <id> --work DIR --slug SLUG [--as-placeholder]
                                         Give a saved piece a new picture
  use-photo <id> own|placeholder              Switch a piece between its two pictures
  list [--sheets DIR] [--available]      Every piece, with wears, wash status and file paths
  edit <id> --json '{"name":"..."}'      Fix a piece's details or price
  outfits --file FILE [--draft DIR] [--replace]
                                         Check outfits and save them; --draft only builds boards

  wear <id...> | --outfit ID [--date D] [--note TEXT] [--wash]
                                         Log what was worn; --wash also puts it in the wash
  unwear --entry ID                      Remove a wear entry
  wash <id...>                           Mark pieces as in the wash
  clean <id...> | --all                  Mark pieces as clean again
  stats [--days 60]                      Unworn pieces, most worn, cost per wear, last 14 days

  weather [--place "Chicago, IL"] [--start D] [--end D] [--save]
                                         Forecast; --save remembers the place as home
  trip --file FILE | --list | --remove ID
                                         Save, list or remove a packing list
  buy --work DIR --slug SLUG [--file FILE]
                                         Compare a possible purchase with the wardrobe

  style [--add TEXT | --remove ID]       What the user likes and dislikes
  attach --garment ID | --outfit ID --photo FILE
                                         Show a photo of yours for a piece or outfit`;

const config = loadConfig();
const log = (message) => process.stderr.write(`${message}\n`);
const print = (value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
const FLAGS = new Set(["inbox", "dry-run", "replace", "help", "available", "wash", "all", "save", "list", "styles", "as-placeholder"]);
const VALUES = new Set(["work", "only", "sheets", "json", "file", "garment", "outfit", "note", "photo", "date", "entry", "days", "place", "start", "end", "remove", "slug", "add", "draft"]);

function parse(argv) {
  const options = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith("--")) { options._.push(argument); continue; }
    const name = argument.slice(2);
    if (FLAGS.has(name)) { options[name] = true; continue; }
    if (!VALUES.has(name)) throw new Error(`Unknown option ${argument}`);
    if (argv[index + 1] === undefined) throw new Error(`${argument} needs a value`);
    options[name] = argv[++index];
  }
  return options;
}

const need = (options, name) => { if (!options[name]) throw new Error(`--${name} is required`); return options[name]; };
const isFile = async (file) => { try { return (await stat(file)).isFile(); } catch { return false; } };

async function status() {
  const [major] = process.versions.node.split(".").map(Number);
  const installed = ["sharp", "onnxruntime-node", "vite"].every((name) => existsSync(path.join(APP_ROOT, "node_modules", name)));
  const library = await store.loadLibrary(config);
  const { outfits } = await store.loadOutfits(config);
  const inbox = await readdir(config.inboxDir, { withFileTypes: true }).catch(() => []);
  const models = {};
  if (installed) {
    const { hasModel } = await import("./lib/segment.mjs");
    for (const name of ["flat", "encoder", "decoder"]) models[name] = await hasModel(name, config.modelsDir);
  }
  const counts = Object.fromEntries(Object.entries(store.PARTS).map(([part, label]) => [label, library.filter((item) => item.part === part).length]));
  print({
    app: APP_ROOT,
    nodeOk: major >= 22,
    dependenciesInstalled: installed,
    installCommand: installed ? null : `npm install --omit=dev --prefix "${APP_ROOT}"`,
    cutoutModelsDownloaded: Boolean(models.encoder && models.decoder),
    dataFolder: config.dataDir,
    settingsFile: config.envFile,
    pieces: library.length,
    counts,
    outfits: outfits.length,
    inboxPhotos: inbox.filter((entry) => entry.isFile() && !entry.name.startsWith(".")).length,
    inTheWash: library.filter((item) => item.inWash).length,
    wearsLogged: (await history.loadWears(config)).entries.length,
    trips: (await history.loadTrips(config)).trips.length,
    homePlace: (await savedPlace(config))?.name || null,
  });
}

async function collectPhotos(inputs) {
  const { PHOTO_EXTENSIONS } = await import("./lib/imaging.mjs");
  const files = [];
  const visit = async (target, depth) => {
    const info = await stat(target).catch(() => { throw new Error(`Not found: ${target}`); });
    if (info.isFile()) { if (PHOTO_EXTENSIONS.has(path.extname(target).toLowerCase())) files.push(target); return; }
    if (depth > 4) return;
    for (const entry of (await readdir(target, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
      if (entry.name.startsWith(".") || ["node_modules", "done"].includes(entry.name) || entry.isSymbolicLink()) continue;
      if (path.resolve(target, entry.name) === config.dataDir) continue;
      await visit(path.join(target, entry.name), depth + 1);
    }
  };
  for (const input of inputs) await visit(path.resolve(input.replace(/^~(?=$|[\\/])/, os.homedir())), 0);
  return [...new Set(files)];
}

async function prep(options) {
  if (!options.inbox && !options._.length) throw new Error("Give a photo folder, one or more photos, or --inbox");
  const files = await collectPhotos(options.inbox ? [config.inboxDir] : options._);
  if (!files.length) throw new Error("No photos found there");
  await prepare(files.map((file) => ({ source: file, label: path.basename(file) })), options);
}

/** Turn photos into a work folder that Claude can read. entries: [{ source, label }] */
async function prepare(entries, options) {
  const { contactSheet, readPhoto, rulerView } = await import("./lib/imaging.mjs");
  const sharp = (await import("sharp")).default;
  const work = options.work ? path.resolve(options.work) : await mkdtemp(path.join(os.tmpdir(), "wardrobe-"));
  for (const name of ["photos", "views", "sheets", "crops", "items", "proofs"]) await mkdir(path.join(work, name), { recursive: true });
  const photos = [];
  const skipped = [];
  const hashes = new Map();
  for (const { source, label } of entries) {
    const bytes = await readFile(source);
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (hashes.has(hash)) { skipped.push({ source, reason: `identical to ${hashes.get(hash)}` }); continue; }
    try {
      const png = await readPhoto(bytes, label);
      const id = `p${String(photos.length + 1).padStart(3, "0")}`;
      const { width, height } = await sharp(png).metadata();
      await sharp(png).flatten({ background: "#ffffff" }).jpeg({ quality: 95 }).toFile(path.join(work, "photos", `${id}.jpg`));
      await writeFile(path.join(work, "views", `${id}.jpg`), await rulerView(png));
      photos.push({ id, source, label, width, height, view: path.join(work, "views", `${id}.jpg`) });
      hashes.set(hash, id);
      log(`${id}  ${label}`);
    } catch (error) { skipped.push({ source, reason: error.message }); }
  }
  if (!photos.length) throw new Error(`None of the photos could be read: ${skipped[0]?.reason}`);
  const sheets = [];
  for (let start = 0; start < photos.length; start += 12) {
    const batch = photos.slice(start, start + 12);
    const file = path.join(work, "sheets", `photos-${sheets.length + 1}.jpg`);
    await writeFile(file, await contactSheet(batch.map((photo) => ({ image: path.join(work, "photos", `${photo.id}.jpg`), label: `${photo.id}  ${photo.label}` }))));
    sheets.push(file);
  }
  await store.atomicJson(path.join(work, "photos.json"), { inbox: Boolean(options.inbox), photos });
  print({ work, sheets, photos, skipped, manifest: path.join(work, "manifest.json") });
}

async function checkedCutout(work, slug) {
  const sharp = (await import("sharp")).default;
  const bytes = await readFile(path.join(work, "items", `${slug}.png`)).catch(() => { throw new Error(`${slug}: no cutout yet; run cut first`); });
  const { channels } = await sharp(bytes).stats();
  if (channels.length !== 4 || channels[3].min !== 0 || channels[3].max === 0) throw new Error(`${slug}: the cutout has no transparent background`);
  return bytes;
}

async function replace(options) {
  const { replacePhoto } = await import("./lib/photos.mjs");
  const work = path.resolve(need(options, "work"));
  const item = (await readManifest(work)).items.find((entry) => entry.slug === need(options, "slug"));
  if (!item) throw new Error(`${options.slug} is not in this work folder`);
  const result = await replacePhoto(config, options._[0], await checkedCutout(work, item.slug), { placeholder: options["as-placeholder"] });
  print({ id: result.item.id, name: result.item.name, showing: options["as-placeholder"] ? "placeholder" : "own", keptOther: Boolean(options["as-placeholder"] ? result.item.ownImage : result.item.placeholderImage), boardsRedrawn: result.boards });
}

/** Draw stand-ins. An entry with an id changes that piece; one without an id adds a new piece. */
async function placeholder(options) {
  const { drawPlaceholder, placeholderRecipe } = await import("./lib/placeholders.mjs");
  const { PATTERNS, PLACEHOLDER_PARTS } = await import("./lib/placeholder-parts.mjs");
  if (options.styles) return print({ stylesAndTheirParts: PLACEHOLDER_PARTS, patterns: PATTERNS });
  const { replacePhoto } = await import("./lib/photos.mjs");
  const { contactSheet } = await import("./lib/imaging.mjs");
  const input = await store.readJson(path.resolve(need(options, "file")), null);
  if (!Array.isArray(input?.items) || !input.items.length) throw new Error("The file must contain an items array");
  const library = await store.loadLibrary(config);
  const drawn = [];
  // Draw and check everything first, so one bad entry changes nothing.
  for (const [index, entry] of input.items.entries()) {
    const saved = entry.id ? library.find((item) => item.id === entry.id) : null;
    if (entry.id && !saved) throw new Error(`${entry.id} is not in the wardrobe`);
    const label = entry.name || saved?.name || `Item ${index + 1}`;
    const details = store.validateDetails(saved ? { ...saved, color: entry.color || saved.color, secondaryColor: entry.secondaryColor === undefined ? saved.secondaryColor : entry.secondaryColor } : entry, label);
    // The same style again means "change these colors", so earlier part colors stay.
    const before = saved?.placeholder && (!entry.style || entry.style === saved.placeholder.style) ? saved.placeholder : null;
    let recipe;
    try { recipe = placeholderRecipe(details.part, { style: entry.style || before?.style, pattern: entry.pattern || before?.pattern, colors: { ...before?.colors, ...entry.colors } }); } catch (error) { throw new Error(`${label}: ${error.message}`); }
    drawn.push({ saved, details, recipe, bytes: await drawPlaceholder({ part: details.part, color: details.color, secondaryColor: details.secondaryColor, ...recipe }) });
  }
  const results = [];
  let boardsRedrawn = 0;
  for (const { saved, details, recipe, bytes } of drawn) {
    let id = saved?.id;
    if (!saved) {
      const uuid = randomUUID();
      id = `import-${uuid}`;
      const current = await store.loadLibrary(config);
      current.push({ id, ...details, palette: [details.color, details.secondaryColor].filter(Boolean), image: null, thumbnail: null, ownImage: null, modeledImage: null, addedAt: store.today(), importJobId: uuid });
      await store.atomicJson(config.libraryFile, current);
    }
    if (saved) {
      const current = await store.loadLibrary(config);
      Object.assign(current.find((item) => item.id === id), { color: details.color, secondaryColor: details.secondaryColor, palette: [details.color, details.secondaryColor].filter(Boolean) });
      await store.atomicJson(config.libraryFile, current);
    }
    const { boards } = await replacePhoto(config, id, bytes, { placeholder: true, recipe });
    boardsRedrawn += boards;
    results.push({ id, name: details.name, new: !saved, image: bytes });
  }
  const folder = await mkdtemp(path.join(os.tmpdir(), "wardrobe-"));
  const sheets = [];
  for (let start = 0; start < results.length; start += 20) {
    const file = path.join(folder, `placeholders-${sheets.length + 1}.jpg`);
    await writeFile(file, await contactSheet(results.slice(start, start + 20).map(({ image, name }) => ({ image, label: name })), { columns: 5, cell: 260, background: "#f4f0e8" }));
    sheets.push(file);
  }
  return print({ added: results.filter((result) => result.new).length, changed: results.filter((result) => !result.new).length, boardsRedrawn, sheets, items: results.map(({ id, name }) => ({ id, name })) });
}

async function switchPhoto(options) {
  const { usePhoto } = await import("./lib/photos.mjs");
  const [id, kind] = options._;
  const result = await usePhoto(config, id, kind);
  print({ id, name: result.item.name, showing: kind, boardsRedrawn: result.boards });
}

function checkItem(item) {
  if (typeof item.slug !== "string" || !store.SLUG.test(item.slug)) throw new Error(`Invalid slug: ${item.slug}`);
  const box = item.box;
  if (!box || !["x", "y", "width", "height"].every((key) => Number.isFinite(box[key]))) throw new Error(`${item.slug}: box needs numeric x, y, width and height`);
  if (box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0 || box.x + box.width > 1000.5 || box.y + box.height > 1000.5) throw new Error(`${item.slug}: box must stay inside 0..1000`);
  for (const key of ["keep", "drop"]) {
    const points = item[key] ?? [];
    if (!Array.isArray(points) || !points.every((point) => Array.isArray(point) && point.length === 2 && point.every((value) => Number.isFinite(value) && value >= 0 && value <= 1000))) throw new Error(`${item.slug}: ${key} must be a list of [x, y] points from 0 to 1000`);
  }
  if (item.method && !["point", "flat"].includes(item.method)) throw new Error(`${item.slug}: method must be "point" or "flat"`);
}

async function readManifest(work) {
  const file = path.join(work, "manifest.json");
  const manifest = await store.readJson(file, null);
  if (!manifest || !Array.isArray(manifest.items)) throw new Error(`${file} must contain an items array`);
  const slugs = manifest.items.map((item) => item.slug);
  const repeated = slugs.find((slug, index) => slugs.indexOf(slug) !== index);
  if (repeated) throw new Error(`Two items share the slug ${repeated}`);
  return manifest;
}

async function cut(options) {
  const { cutOut } = await import("./lib/segment.mjs");
  const { contactSheet, cutoutProof, frameGarment } = await import("./lib/imaging.mjs");
  const work = path.resolve(need(options, "work"));
  const only = options.only ? new Set(options.only.split(",").map((slug) => slug.trim())) : null;
  const items = (await readManifest(work)).items.filter((item) => (only ? only.has(item.slug) : item.status === "cut"));
  if (!items.length) throw new Error('Nothing to cut. Mark items with status "cut" or name them with --only');
  for (const item of items) checkItem(item);
  const results = [];
  for (const [index, item] of items.entries()) {
    const photo = path.join(work, "photos", `${path.basename(String(item.photo))}.jpg`);
    log(`${index + 1}/${items.length}  ${item.slug}`);
    try {
      if (!await isFile(photo)) throw new Error(`photo ${item.photo} is not in this work folder`);
      const cutout = await cutOut(photo, { box: item.box, method: item.method || "point", keep: item.keep || [], drop: item.drop || [], modelsDir: config.modelsDir, log });
      const garment = await frameGarment(cutout.png);
      const file = path.join(work, "items", `${item.slug}.png`);
      const proof = path.join(work, "proofs", `${item.slug}.png`);
      await writeFile(file, garment);
      await writeFile(proof, await cutoutProof(cutout.crop, garment));
      const warnings = [];
      if (cutout.coverage < 0.08) warnings.push("very little was kept; check the box and points");
      if (cutout.touchesEdge > 0.04) warnings.push("runs into the crop edge; the box may be too tight");
      if (cutout.pieces > 1 && !["shoes", "accessories_up"].includes(item.part)) warnings.push(`${cutout.pieces} separate pieces; part of the item may be missing`);
      results.push({ slug: item.slug, ok: true, proof, warnings });
    } catch (error) { results.push({ slug: item.slug, ok: false, error: error.message }); }
  }
  const good = results.filter((result) => result.ok);
  const sheets = [];
  for (let start = 0; start < good.length; start += 6) {
    const file = path.join(work, "sheets", `cutouts-${Date.now()}-${sheets.length + 1}.jpg`);
    await writeFile(file, await contactSheet(good.slice(start, start + 6).map((result) => ({ image: result.proof, label: result.slug })), { columns: 2, cell: 700, cellHeight: 350 }));
    sheets.push(file);
  }
  print({ cut: good.length, failed: results.length - good.length, sheets, results });
  if (!good.length) process.exitCode = 1;
}

async function importItems(options) {
  const work = path.resolve(need(options, "work"));
  const manifest = await readManifest(work);
  const accepted = manifest.items.filter((item) => item.status === "accepted");
  if (!accepted.length) throw new Error('No items have status "accepted"');
  const prepared = [];
  for (const item of accepted) {
    checkItem(item);
    const details = store.validateDetails(item, item.slug);
    const bytes = await checkedCutout(work, item.slug);
    const uuid = store.stableUuid(bytes);
    prepared.push({ details, bytes, uuid, id: `import-${uuid}` });
  }
  const library = await store.loadLibrary(config);
  let added = 0;
  for (const { details, uuid, id } of prepared) {
    const url = `${store.LIBRARY_URL}/${id}-garment.png`;
    const { inWash, price, ...described } = details;
    const record = { id, ...described, ...(price === null ? {} : { price }), palette: [details.color, details.secondaryColor].filter(Boolean), image: url, thumbnail: url, ownImage: url, importJobId: uuid };
    const at = library.findIndex((entry) => entry.id === id);
    if (at === -1) { library.push({ price: null, ...record, modeledImage: null, inWash: false, addedAt: store.today() }); added += 1; } else library[at] = { ...library[at], ...record };
  }
  let inboxCleared = 0;
  if (!options["dry-run"]) {
    await mkdir(config.importedDir, { recursive: true });
    for (const { id, bytes } of prepared) await writeFile(path.join(config.importedDir, `${id}-garment.png`), bytes);
    await store.atomicJson(config.libraryFile, library);
    const { inbox, photos } = await store.readJson(path.join(work, "photos.json"), { inbox: false, photos: [] });
    const unfinished = new Set(manifest.items.filter((item) => item.status === "cut").map((item) => item.photo));
    if (inbox) {
      await mkdir(path.join(config.inboxDir, "done"), { recursive: true });
      for (const photo of photos) {
        if (unfinished.has(photo.id) || !await isFile(photo.source)) continue;
        await rename(photo.source, path.join(config.inboxDir, "done", path.basename(photo.source)));
        inboxCleared += 1;
      }
    }
  }
  print({ dryRun: Boolean(options["dry-run"]), added, updated: prepared.length - added, total: library.length, inboxCleared, library: config.libraryFile, items: prepared.map(({ id, details }) => ({ id, name: details.name, part: details.part })) });
}

async function list(options) {
  const library = history.withHistory(await store.loadLibrary(config), await history.loadWears(config));
  const items = library.filter((item) => !options.available || !item.inWash).map((item) => ({ id: item.id, name: item.name, part: item.part, color: item.color, secondaryColor: item.secondaryColor || null, tags: item.tags || [], price: item.price, inWash: item.inWash, wears: item.wears, lastWorn: item.lastWorn, idleDays: item.idleDays, photo: item.placeholderImage && item.image === item.placeholderImage ? "placeholder" : "own", ...(item.placeholder ? { placeholder: item.placeholder } : {}), file: store.localPath(config, item.image) }));
  const sheets = [];
  if (options.sheets) {
    const { contactSheet } = await import("./lib/imaging.mjs");
    const folder = path.resolve(options.sheets);
    await mkdir(folder, { recursive: true });
    const order = Object.keys(store.PARTS);
    const sorted = [];
    for (const item of [...items].sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part))) if (item.file && await isFile(item.file)) sorted.push(item);
    for (let start = 0; start < sorted.length; start += 12) {
      const file = path.join(folder, `wardrobe-${sheets.length + 1}.jpg`);
      await writeFile(file, await contactSheet(sorted.slice(start, start + 12).map((item) => ({ image: item.file, label: item.name })), { background: "#f4f0e8" }));
      sheets.push(file);
    }
  }
  print({ total: items.length, sheets, items });
}

async function edit(options) {
  const [id] = options._;
  const library = await store.loadLibrary(config);
  const at = library.findIndex((item) => item.id === id);
  if (at === -1) throw new Error(`${id} is not in the wardrobe`);
  const details = store.validateDetails({ ...library[at], ...JSON.parse(need(options, "json")) }, id);
  library[at] = { ...library[at], ...details, palette: [details.color, details.secondaryColor].filter(Boolean) };
  await store.atomicJson(config.libraryFile, library);
  const { redrawPlaceholder } = await import("./lib/photos.mjs");
  print({ id, ...details, placeholderRedrawn: await redrawPlaceholder(config, id) });
}

async function outfits(options) {
  const { outfitBoard } = await import("./lib/imaging.mjs");
  const incoming = await store.readJson(path.resolve(need(options, "file")), null);
  if (!incoming || !Array.isArray(incoming.outfits) || !incoming.outfits.length) throw new Error("The file must contain an outfits array");
  const library = await store.loadLibrary(config);
  const log = await history.loadWears(config);
  const saved = (await store.loadOutfits(config)).outfits;
  const kept = options.replace ? [] : saved.filter((outfit) => !incoming.outfits.some((next) => next.id === outfit.id));
  const seen = new Map(kept.map((outfit) => [store.outfitKey(outfit.garmentIds), outfit.id]));
  const ids = new Set();
  const checked = incoming.outfits.map((outfit) => {
    const garments = store.validateOutfit(outfit, library);
    if (ids.has(outfit.id)) throw new Error(`Two outfits share the id ${outfit.id}`);
    ids.add(outfit.id);
    const key = store.outfitKey(outfit.garmentIds);
    if (seen.has(key)) throw new Error(`${outfit.id} uses the same pieces as ${seen.get(key)}`);
    seen.set(key, outfit.id);
    return { outfit, garments };
  });
  const boardOf = (garments) => outfitBoard(garments.map((garment) => ({ part: garment.part, file: store.localPath(config, garment.image) })));
  if (options.draft) {
    const directory = path.resolve(options.draft);
    await mkdir(directory, { recursive: true });
    const boards = [];
    for (const { outfit, garments } of checked) {
      const file = path.join(directory, `${outfit.id}.png`);
      await writeFile(file, await boardOf(garments));
      boards.push({ id: outfit.id, file, warnings: history.outfitWarnings(garments, log) });
    }
    return print({ saved: 0, drafts: boards });
  }
  await mkdir(config.outfitImageDir, { recursive: true });
  const records = [];
  for (const { outfit, garments } of checked) {
    const board = `${outfit.id}-board.png`;
    await writeFile(path.join(config.outfitImageDir, board), await boardOf(garments));
    const before = saved.find((entry) => entry.id === outfit.id);
    const same = before && store.outfitKey(before.garmentIds) === store.outfitKey(outfit.garmentIds);
    records.push({
      id: outfit.id,
      name: outfit.name.trim().slice(0, 120),
      occasion: store.cleanTags(outfit.occasion),
      garmentIds: outfit.garmentIds,
      reason: String(outfit.reason || "").slice(0, 400),
      setting: String(outfit.setting || "").slice(0, 200),
      board: `${store.OUTFIT_URL}/${board}`,
      image: same ? before.image : null,
    });
  }
  await store.atomicJson(config.outfitsFile, { version: 1, outfits: [...kept, ...records] });
  print({ saved: records.length, total: kept.length + records.length, file: config.outfitsFile, boards: records.map((record, index) => ({ id: record.id, name: record.name, file: store.localPath(config, record.board), warnings: history.outfitWarnings(checked[index].garments, log) })) });
}

async function wear(options) {
  if (!options._.length && !options.outfit) throw new Error("Name the pieces worn, or use --outfit");
  const entry = await history.addWear(config, { garmentIds: options._, outfitId: options.outfit || null, date: options.date || store.today(), note: options.note, wash: options.wash });
  const library = await store.loadLibrary(config);
  print({ ...entry, names: entry.garmentIds.map((id) => library.find((item) => item.id === id)?.name) });
}

async function setWash(ids, inWash) {
  const library = await store.loadLibrary(config);
  for (const id of ids) if (!library.some((item) => item.id === id)) throw new Error(`${id} is not in the wardrobe`);
  const changed = library.filter((item) => ids.includes(item.id));
  for (const item of changed) item.inWash = inWash;
  await store.atomicJson(config.libraryFile, library);
  print({ [inWash ? "inTheWash" : "clean"]: changed.map((item) => item.name) });
}

async function wash(options) {
  if (!options._.length) throw new Error("Name the pieces to put in the wash");
  await setWash(options._, true);
}

async function clean(options) {
  if (!options.all && !options._.length) throw new Error("Name the pieces, or use --all");
  await setWash(options.all ? (await store.loadLibrary(config)).filter((item) => item.inWash).map((item) => item.id) : options._, false);
}

async function stats(options) {
  const days = Number(options.days || 60);
  if (!Number.isInteger(days) || days < 1) throw new Error("--days must be a whole number above zero");
  print(history.wardrobeStats(await store.loadLibrary(config), await history.loadWears(config), { days }));
}

async function weather(options) {
  const place = options.place ? await findPlace(options.place) : await savedPlace(config);
  if (!place) throw new Error('No home place is saved. Use --place "City, State or Country"');
  const start = options.start || store.today();
  const result = await forecast(place, { start, end: options.end || start });
  if (options.save) await savePlace(config, place);
  print(result);
}

/** Packing list from the outfits planned for a trip. */
async function trip(options) {
  const collection = await history.loadTrips(config);
  if (options.list) return print({ trips: collection.trips });
  if (options.remove) {
    const trips = collection.trips.filter((entry) => entry.id !== options.remove);
    if (trips.length === collection.trips.length) throw new Error(`${options.remove} is not a saved trip`);
    await store.atomicJson(config.tripsFile, { ...collection, trips });
    return print({ removed: options.remove });
  }
  const { contactSheet } = await import("./lib/imaging.mjs");
  const plan = await store.readJson(path.resolve(need(options, "file")), null);
  if (!plan || typeof plan !== "object") throw new Error("The trip file is missing or empty");
  if (!store.SLUG.test(plan.id || "")) throw new Error(`Invalid trip id: ${plan.id}`);
  if (typeof plan.name !== "string" || !plan.name.trim()) throw new Error("The trip needs a name");
  if (!store.isDate(plan.start) || !store.isDate(plan.end) || store.daysBetween(plan.start, plan.end) < 0) throw new Error("start and end must look like 2026-01-31, in order");
  if (!Array.isArray(plan.looks) || !plan.looks.length) throw new Error("The trip needs a looks array");
  const library = await store.loadLibrary(config);
  const looks = plan.looks.map((look, index) => {
    if (look.date && (!store.isDate(look.date) || store.daysBetween(plan.start, look.date) < 0 || store.daysBetween(look.date, plan.end) < 0)) throw new Error(`Look ${index + 1}: date is outside the trip`);
    store.validateOutfit({ id: `look-${index + 1}`, name: look.name, garmentIds: look.garmentIds }, library);
    return { date: look.date || null, name: look.name.trim().slice(0, 120), garmentIds: look.garmentIds };
  });
  const order = Object.keys(store.PARTS);
  const pieces = library.filter((item) => looks.some((look) => look.garmentIds.includes(item.id))).sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part));
  const before = collection.trips.find((entry) => entry.id === plan.id);
  const extras = (Array.isArray(plan.extras) ? plan.extras : []).filter((extra) => typeof extra === "string" && extra.trim()).map((extra) => extra.trim().slice(0, 120)).slice(0, 40);
  const garmentIds = pieces.map((item) => item.id);
  const stillPacked = (before?.packed || []).filter((key) => garmentIds.includes(key) || (key.startsWith("extra-") && before.extras[Number(key.slice(6))] === extras[Number(key.slice(6))]));
  const record = { id: plan.id, name: plan.name.trim().slice(0, 120), place: String(plan.place || "").slice(0, 120), start: plan.start, end: plan.end, weather: String(plan.weather || "").slice(0, 300), looks, garmentIds, extras, packed: stillPacked };
  await store.atomicJson(config.tripsFile, { version: 1, trips: [...collection.trips.filter((entry) => entry.id !== record.id), record] });
  await mkdir(config.outfitImageDir, { recursive: true });
  const sheet = path.join(config.outfitImageDir, `trip-${record.id}.jpg`);
  await writeFile(sheet, await contactSheet(pieces.map((item) => ({ image: store.localPath(config, item.image), label: item.name })), { background: "#f4f0e8" }));
  return print({
    saved: record.id,
    sheet,
    pack: pieces.map((item) => ({ name: item.name, part: item.part, usedInLooks: looks.filter((look) => look.garmentIds.includes(item.id)).length })),
    extras,
    washFirst: pieces.filter((item) => item.inWash).map((item) => item.name),
  });
}

/** Facts for a buying decision: what is similar, and which real outfits it makes. */
async function buy(options) {
  const { outfitBoard } = await import("./lib/imaging.mjs");
  const work = path.resolve(need(options, "work"));
  const item = (await readManifest(work)).items.find((entry) => entry.slug === need(options, "slug"));
  if (!item) throw new Error(`${options.slug} is not in this work folder`);
  const details = store.validateDetails(item, item.slug);
  const image = path.join(work, "items", `${item.slug}.png`);
  if (!await isFile(image)) throw new Error(`${item.slug}: no cutout yet; run cut first`);
  const library = await store.loadLibrary(config);
  const candidate = { id: "candidate", ...details };
  const result = {
    candidate: { name: details.name, part: details.part, color: details.color, price: details.price },
    ownedInCategory: library.filter((entry) => entry.part === details.part).length,
    closest: history.similarPieces(candidate, library).slice(0, 5).map((entry) => ({ ...entry, file: store.localPath(config, library.find((owned) => owned.id === entry.id).image) })),
    boards: [],
  };
  if (options.file) {
    const { outfits: looks } = await store.readJson(path.resolve(options.file), {}) || {};
    if (!Array.isArray(looks) || !looks.length) throw new Error("The file must contain an outfits array");
    const folder = path.join(work, "boards");
    await mkdir(folder, { recursive: true });
    const seen = new Set();
    for (const look of looks) {
      const garments = store.validateOutfit(look, [...library, candidate]);
      if (!look.garmentIds.includes("candidate")) throw new Error(`${look.id}: must include "candidate"`);
      const key = store.outfitKey(look.garmentIds);
      if (seen.has(key)) throw new Error(`${look.id} repeats another combination`);
      seen.add(key);
      const file = path.join(folder, `${look.id}.png`);
      await writeFile(file, await outfitBoard(garments.map((garment) => ({ part: garment.part, file: garment.id === "candidate" ? image : store.localPath(config, garment.image) }))));
      result.boards.push({ id: look.id, name: look.name, file });
    }
  }
  print(result);
}

/** A prompt and the images to go with it, for a photo the user makes in another tool. */
async function style(options) {
  const notes = await store.readJson(config.styleFile, []);
  if (options.add !== undefined) {
    const note = options.add.trim().slice(0, 300);
    if (!note) throw new Error("The note is empty");
    if (!notes.some((entry) => entry.note.toLowerCase() === note.toLowerCase())) notes.push({ id: notes.reduce((highest, entry) => Math.max(highest, entry.id), 0) + 1, note, added: store.today() });
  }
  if (options.remove) {
    const at = notes.findIndex((entry) => String(entry.id) === options.remove);
    if (at === -1) throw new Error("No style note has that id");
    notes.splice(at, 1);
  }
  if (options.add || options.remove) await store.atomicJson(config.styleFile, notes);
  print({ notes });
}

async function attach(options) {
  const { readPhoto } = await import("./lib/imaging.mjs");
  const bytes = await readPhoto(path.resolve(need(options, "photo")));
  if (Boolean(options.garment) === Boolean(options.outfit)) throw new Error("Give either --garment or --outfit");
  if (options.garment) {
    const library = await store.loadLibrary(config);
    const item = library.find((entry) => entry.id === options.garment);
    if (!item) throw new Error(`${options.garment} is not in the wardrobe`);
    const name = `${item.id}-modeled.png`;
    await writeFile(path.join(config.importedDir, name), bytes);
    item.modeledImage = `${store.LIBRARY_URL}/${name}`;
    await store.atomicJson(config.libraryFile, library);
    return print({ attached: item.id });
  }
  const collection = await store.loadOutfits(config);
  const outfit = collection.outfits.find((entry) => entry.id === options.outfit);
  if (!outfit) throw new Error(`${options.outfit} is not a saved outfit`);
  const name = `${outfit.id}-photo.png`;
  await writeFile(path.join(config.outfitImageDir, name), bytes);
  outfit.image = `${store.OUTFIT_URL}/${name}`;
  await store.atomicJson(config.outfitsFile, collection);
  return print({ attached: outfit.id });
}

const commands = {
  status, prep, placeholder, cut, replace, "use-photo": switchPhoto, import: importItems, list, edit, outfits, wear, wash, clean, stats, weather, trip, buy, style, attach,
  unwear: async (options) => {
    if (!await history.removeWear(config, need(options, "entry"))) throw new Error("No wear entry has that id");
    print({ removed: options.entry });
  },
};

try {
  const [name, ...rest] = process.argv.slice(2);
  if (!name || ["help", "--help", "-h"].includes(name)) process.stdout.write(`${HELP}\n`);
  else {
    if (!Object.hasOwn(commands, name)) throw new Error(`Unknown command ${name}. Run with --help.`);
    await commands[name](parse(rest));
  }
} catch (error) {
  const missing = error.code === "ERR_MODULE_NOT_FOUND";
  process.stderr.write(`Error: ${missing ? `Dependencies are not installed. Run: npm install --omit=dev --prefix "${APP_ROOT}"` : error.message}\n`);
  process.exitCode = 1;
}
