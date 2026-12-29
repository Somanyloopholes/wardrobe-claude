#!/usr/bin/env node
// Command line used by the Claude skills. Prints JSON on stdout, progress on stderr.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { APP_ROOT, loadConfig } from "./lib/config.mjs";
import * as store from "./lib/library.mjs";

const HELP = `wardrobe <command>

  status                                 What is installed, configured and saved
  prep <folder|photo...> | --inbox       Ready photos for cataloging; prints the work folder
  cut --work DIR [--only a,b]            Cut out manifest items marked "cut"
  import --work DIR [--dry-run]          Save accepted items to the wardrobe
  list [--sheets DIR]                    Every piece, with file paths
  edit <id> --json '{"name":"..."}'      Fix a piece's details
  outfits --file FILE [--replace]        Check outfits, build boards, save them
  prompt --garment ID | --outfit ID      Prompt and reference files for a generated photo
  photo --garment ID | --outfit ID --out FILE [--note TEXT]
                                         Generate one photo (needs OPENAI_API_KEY)
  attach --garment ID | --outfit ID --photo FILE
                                         Attach an approved photo`;

const config = loadConfig();
const log = (message) => process.stderr.write(`${message}\n`);
const print = (value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
const FLAGS = new Set(["inbox", "dry-run", "replace", "help"]);
const VALUES = new Set(["work", "only", "sheets", "json", "file", "garment", "outfit", "out", "note", "photo"]);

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
    generatedPhotos: {
      available: Boolean(config.openaiKey) && await isFile(config.referenceFile),
      openaiKeySet: Boolean(config.openaiKey),
      referencePhoto: config.referenceFile,
      referencePhotoFound: await isFile(config.referenceFile),
    },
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
  const { contactSheet, readPhoto, rulerView } = await import("./lib/imaging.mjs");
  const sharp = (await import("sharp")).default;
  if (!options.inbox && !options._.length) throw new Error("Give a photo folder, one or more photos, or --inbox");
  const files = await collectPhotos(options.inbox ? [config.inboxDir] : options._);
  if (!files.length) throw new Error("No photos found there");
  const work = options.work ? path.resolve(options.work) : await mkdtemp(path.join(os.tmpdir(), "wardrobe-"));
  for (const name of ["photos", "views", "sheets", "crops", "items", "proofs"]) await mkdir(path.join(work, name), { recursive: true });
  const photos = [];
  const skipped = [];
  const hashes = new Map();
  for (const source of files) {
    const hash = createHash("sha256").update(await readFile(source)).digest("hex");
    if (hashes.has(hash)) { skipped.push({ source, reason: `identical to ${hashes.get(hash)}` }); continue; }
    try {
      const png = await readPhoto(source);
      const id = `p${String(photos.length + 1).padStart(3, "0")}`;
      const { width, height } = await sharp(png).metadata();
      await sharp(png).flatten({ background: "#ffffff" }).jpeg({ quality: 95 }).toFile(path.join(work, "photos", `${id}.jpg`));
      await writeFile(path.join(work, "views", `${id}.jpg`), await rulerView(png));
      photos.push({ id, source, width, height, view: path.join(work, "views", `${id}.jpg`) });
      hashes.set(hash, id);
      log(`${id}  ${path.basename(source)}`);
    } catch (error) { skipped.push({ source, reason: error.message }); }
  }
  if (!photos.length) throw new Error(`None of the photos could be read: ${skipped[0]?.reason}`);
  const sheets = [];
  for (let start = 0; start < photos.length; start += 12) {
    const batch = photos.slice(start, start + 12);
    const file = path.join(work, "sheets", `photos-${sheets.length + 1}.jpg`);
    await writeFile(file, await contactSheet(batch.map((photo) => ({ image: path.join(work, "photos", `${photo.id}.jpg`), label: `${photo.id}  ${path.basename(photo.source)}` }))));
    sheets.push(file);
  }
  await store.atomicJson(path.join(work, "photos.json"), { inbox: Boolean(options.inbox), photos });
  print({ work, sheets, photos, skipped, manifest: path.join(work, "manifest.json") });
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
  const sharp = (await import("sharp")).default;
  const work = path.resolve(need(options, "work"));
  const manifest = await readManifest(work);
  const accepted = manifest.items.filter((item) => item.status === "accepted");
  if (!accepted.length) throw new Error('No items have status "accepted"');
  const prepared = [];
  for (const item of accepted) {
    checkItem(item);
    const details = store.validateDetails(item, item.slug);
    const bytes = await readFile(path.join(work, "items", `${item.slug}.png`)).catch(() => { throw new Error(`${item.slug}: no cutout yet; run cut first`); });
    const { channels } = await sharp(bytes).stats();
    if (channels.length !== 4 || channels[3].min !== 0 || channels[3].max === 0) throw new Error(`${item.slug}: the cutout has no transparent background`);
    const uuid = store.stableUuid(bytes);
    prepared.push({ details, bytes, uuid, id: `import-${uuid}` });
  }
  const library = await store.loadLibrary(config);
  let added = 0;
  for (const { details, uuid, id } of prepared) {
    const url = `${store.LIBRARY_URL}/${id}-garment.png`;
    const record = { id, ...details, palette: [details.color, details.secondaryColor].filter(Boolean), image: url, thumbnail: url, importJobId: uuid };
    const at = library.findIndex((entry) => entry.id === id);
    if (at === -1) { library.push({ ...record, modeledImage: null }); added += 1; } else library[at] = { ...library[at], ...record };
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
  const library = await store.loadLibrary(config);
  const items = library.map((item) => ({ id: item.id, name: item.name, part: item.part, color: item.color, secondaryColor: item.secondaryColor || null, tags: item.tags || [], file: store.localPath(config, item.image), hasPhoto: Boolean(item.modeledImage) }));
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
  print({ id, ...details });
}

async function outfits(options) {
  const { outfitBoard } = await import("./lib/imaging.mjs");
  const incoming = await store.readJson(path.resolve(need(options, "file")), null);
  if (!incoming || !Array.isArray(incoming.outfits) || !incoming.outfits.length) throw new Error("The file must contain an outfits array");
  const library = await store.loadLibrary(config);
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
  await mkdir(config.outfitImageDir, { recursive: true });
  const records = [];
  for (const { outfit, garments } of checked) {
    const board = `${outfit.id}-board.png`;
    await writeFile(path.join(config.outfitImageDir, board), await outfitBoard(garments.map((garment) => ({ part: garment.part, file: store.localPath(config, garment.image) }))));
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
  print({ saved: records.length, total: kept.length + records.length, file: config.outfitsFile, boards: records.map((record) => ({ id: record.id, name: record.name, file: store.localPath(config, record.board) })) });
}

/** The prompt and reference images for a generated photo of a piece or an outfit. */
async function photoPlan(options) {
  const { modeledPrompt, outfitPrompt } = await import("./lib/prompts.mjs");
  if (Boolean(options.garment) === Boolean(options.outfit)) throw new Error("Give either --garment or --outfit");
  const library = await store.loadLibrary(config);
  if (options.garment) {
    const garment = library.find((item) => item.id === options.garment);
    if (!garment) throw new Error(`${options.garment} is not in the wardrobe`);
    return { prompt: modeledPrompt(garment, options.note), references: [config.referenceFile, store.localPath(config, garment.image)], size: "1536x1024" };
  }
  const outfit = (await store.loadOutfits(config)).outfits.find((entry) => entry.id === options.outfit);
  if (!outfit) throw new Error(`${options.outfit} is not a saved outfit`);
  const garments = store.validateOutfit(outfit, library);
  return { prompt: outfitPrompt(outfit, garments, options.note), references: [config.referenceFile, ...garments.map((garment) => store.localPath(config, garment.image))], size: "1024x1024" };
}

async function photo(options) {
  const out = path.resolve(need(options, "out"));
  const plan = await photoPlan(options);
  if (!config.openaiKey) throw new Error(`Generated photos need OPENAI_API_KEY in ${config.envFile}. Claude can't create images itself.`);
  for (const file of plan.references) if (!await isFile(file)) throw new Error(`Missing reference image: ${file}`);
  const { editImage } = await import("./lib/providers.mjs");
  log("Generating one photo with OpenAI (billed to your key)");
  const bytes = await editImage(config, plan);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, bytes);
  print({ photo: out, attached: false });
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
    return print({ attached: item.id, file: path.join(config.importedDir, name) });
  }
  const collection = await store.loadOutfits(config);
  const outfit = collection.outfits.find((entry) => entry.id === options.outfit);
  if (!outfit) throw new Error(`${options.outfit} is not a saved outfit`);
  const name = `${outfit.id}-photo.png`;
  await writeFile(path.join(config.outfitImageDir, name), bytes);
  outfit.image = `${store.OUTFIT_URL}/${name}`;
  await store.atomicJson(config.outfitsFile, collection);
  return print({ attached: outfit.id, file: path.join(config.outfitImageDir, name) });
}

const commands = { status, prep, cut, import: importItems, list, edit, outfits, prompt: async (options) => print(await photoPlan(options)), photo, attach };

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
