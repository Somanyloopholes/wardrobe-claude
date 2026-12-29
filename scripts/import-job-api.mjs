import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { loadConfig } from "./lib/config.mjs";
import { frameGarment, PHOTO_EXTENSIONS, readPhoto } from "./lib/imaging.mjs";
import { atomicJson, cleanTags, today, loadLibrary, loadOutfits, OUTFIT_URL, PARTS as PART_LABELS, validateDetails } from "./lib/library.mjs";
import { detectClothing } from "./lib/vision.mjs";
import { addWear, loadTrips, loadWears, removeWear, withHistory } from "./lib/history.mjs";
import { placeholderRecipe } from "./lib/placeholders.mjs";
import { redrawPlaceholder, removePhotos, usePhoto } from "./lib/photos.mjs";
import { cutOut } from "./lib/segment.mjs";

const API_ROOT = "/api/import/jobs";
const ASSET_ROOT = "/api/import/assets";
const LIBRARY_ASSET_ROOT = "/api/import/library";
const STAGES = new Set(["crop", "garment"]);
const DECISIONS = new Set(["approve", "reject"]);
const PARTS = new Set(Object.keys(PART_LABELS));
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function json(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(value));
}

async function body(req, limit = 25 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("Expected a JSON request body"), { status: 400 }); }
}

function publicJob(job) {
  const copy = structuredClone(job);
  delete copy.internal;
  return copy;
}

function decodeImage(input) {
  const raw = input.imageDataUrl || input.imageBase64;
  if (!raw || typeof raw !== "string") throw Object.assign(new Error("imageDataUrl or imageBase64 is required"), { status: 400 });
  const match = raw.match(/^data:([^;]+);base64,(.+)$/s);
  const mime = match?.[1] || input.mimeType || "image/png";
  const data = Buffer.from(match?.[2] || raw, "base64");
  if (!data.length) throw Object.assign(new Error("Image payload is empty"), { status: 400 });
  return { data, mime };
}

function normalizeMetadata(value = {}) {
  const metadata = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const color = typeof metadata.color === "string" && HEX_COLOR.test(metadata.color) ? metadata.color.toLowerCase() : "#d8d0c2";
  const secondaryColor = typeof metadata.secondaryColor === "string" && HEX_COLOR.test(metadata.secondaryColor) ? metadata.secondaryColor.toLowerCase() : null;
  return {
    name: typeof metadata.name === "string" ? metadata.name.trim().slice(0, 120) || "New piece" : "New piece",
    part: PARTS.has(metadata.part) ? metadata.part : "upperbody",
    color,
    secondaryColor,
    tags: cleanTags(metadata.tags),
    boundingBox: normalizeBoundingBox(metadata.boundingBox || metadata.box),
    keep: normalizePoints(metadata.keep),
    drop: normalizePoints(metadata.drop),
  };
}

function normalizePoints(value) {
  if (!Array.isArray(value)) return [];
  return value.map((point) => (Array.isArray(point) ? point : [point?.x, point?.y]).map(Number))
    .filter((point) => point.length === 2 && point.every((number) => Number.isFinite(number) && number >= 0 && number <= 1000)).slice(0, 6);
}

function normalizeBoundingBox(value = {}) {
  const box = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const number = (key, fallback) => Number.isFinite(Number(box[key])) ? Math.round(Number(box[key])) : fallback;
  const x = Math.max(0, Math.min(999, number("x", 0)));
  const y = Math.max(0, Math.min(999, number("y", 0)));
  const width = Math.max(1, Math.min(1000 - x, number("width", 1000 - x)));
  const height = Math.max(1, Math.min(1000 - y, number("height", 1000 - y)));
  return { x, y, width, height };
}

async function cropDetectedItem(bytes, boundingBox) {
  const normalized = bytes;
  const { width, height } = await sharp(normalized).metadata();
  const box = normalizeBoundingBox(boundingBox);
  const rawLeft = (box.x / 1000) * width;
  const rawTop = (box.y / 1000) * height;
  const rawWidth = (box.width / 1000) * width;
  const rawHeight = (box.height / 1000) * height;
  const padding = Math.max(12, Math.round(Math.max(rawWidth, rawHeight) * 0.08));
  const left = Math.max(0, Math.floor(rawLeft - padding));
  const top = Math.max(0, Math.floor(rawTop - padding));
  const right = Math.min(width, Math.ceil(rawLeft + rawWidth + padding));
  const bottom = Math.min(height, Math.ceil(rawTop + rawHeight + padding));
  return sharp(normalized).extract({ left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) }).png().toBuffer();
}

function stageState() {
  return { status: "pending", decision: null, attempts: 0, assetUrl: null, error: null, updatedAt: null };
}

export function wardrobeImportApi(options = {}) {
  let config;
  let jobsDir;
  let importedFile;
  let libraryAssetDir;
  const running = new Map();
  // Re-read on each use, so adding a key needs no restart.
  const settings = () => (options.config ? { ...loadConfig(), ...options.config } : loadConfig());

  async function setupStatus() {
    const current = settings();
    const waiting = await readdir(current.inboxDir, { withFileTypes: true }).catch(() => []);
    return {
      ready: true,
      // "auto": photos are cataloged here. "inbox": photos wait for the Claude skill.
      mode: current.anthropicKey ? "auto" : "inbox",
      inboxCount: waiting.filter((entry) => entry.isFile() && !entry.name.startsWith(".")).length,
    };
  }

  async function loadJob(id) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
    try { return JSON.parse(await readFile(path.join(jobsDir, id, "job.json"), "utf8")); }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
  }

  async function saveJob(job) {
    job.updatedAt = new Date().toISOString();
    await atomicJson(path.join(jobsDir, job.id, "job.json"), job);
  }

  const loadImported = () => loadLibrary(config);

  async function persistImported(job) {
    const id = `import-${job.id}`;
    await mkdir(libraryAssetDir, { recursive: true });
    const garmentName = `${id}-garment.png`;
    const garmentSource = job.stages.garment.assetUrl
      ? path.basename(new URL(job.stages.garment.assetUrl, "http://localhost").pathname)
      : `garment-${job.stages.garment.attempts}.png`;
    await copyFile(path.join(jobsDir, job.id, garmentSource), path.join(libraryAssetDir, garmentName));
    const metadata = job.metadata || {};
    const records = await loadImported();
    const existing = records.find((record) => record.id === id);
    const record = {
      id,
      name: metadata.name || "New piece",
      part: metadata.part || "upperbody",
      color: metadata.color || "#d8d0c2",
      secondaryColor: metadata.secondaryColor || null,
      palette: [metadata.color, metadata.secondaryColor].filter(Boolean),
      tags: Array.isArray(metadata.tags) ? metadata.tags : [],
      image: `${LIBRARY_ASSET_ROOT}/${garmentName}`,
      thumbnail: `${LIBRARY_ASSET_ROOT}/${garmentName}`,
      modeledImage: existing?.modeledImage || null,
      addedAt: existing?.addedAt || today(),
      inWash: existing?.inWash || false,
      price: existing?.price ?? null,
      importJobId: job.id,
    };
    const next = [...records.filter((item) => item.id !== id), record];
    await atomicJson(importedFile, next);
    return record;
  }

  async function generate(job, stageName) {
    const lock = `${job.id}:${stageName}`;
    if (running.has(lock)) return running.get(lock);
    const task = (async () => {
      const current = await loadJob(job.id);
      const stage = current.stages[stageName];
      stage.status = "processing"; stage.decision = null; stage.error = null; stage.attempts += 1; stage.updatedAt = new Date().toISOString();
      await saveJob(current);
      try {
        const dir = path.join(jobsDir, current.id);
        const output = path.join(dir, `${stageName}-${stage.attempts}.png`);
        const currentSettings = settings();
        // Retrying switches between the two local methods.
        const method = stage.attempts % 2 ? "point" : "flat";
        const box = current.metadata.boundingBox;
        const keep = current.metadata.keep?.length ? current.metadata.keep : [[box.x + box.width / 2, box.y + box.height / 2]];
        const cutout = await cutOut(path.join(dir, current.internal.originalFile), { box, method, keep, drop: current.metadata.drop || [], modelsDir: currentSettings.modelsDir, log: (message) => console.log(message) });
        const bytes = await frameGarment(cutout.png);
        await writeFile(output, bytes);
        const fresh = await loadJob(current.id);
        fresh.stages[stageName].status = "review";
        fresh.stages[stageName].assetUrl = `${ASSET_ROOT}/${fresh.id}/${path.basename(output)}`;
        fresh.stages[stageName].updatedAt = new Date().toISOString();
        await saveJob(fresh);
      } catch (error) {
        const fresh = await loadJob(current.id);
        fresh.stages[stageName].status = "failed"; fresh.stages[stageName].error = error.message; fresh.stages[stageName].updatedAt = new Date().toISOString();
        await saveJob(fresh);
      }
    })().finally(() => running.delete(lock));
    running.set(lock, task);
    return task;
  }

  async function handler(req, res, next) {
    const url = new URL(req.url, "http://localhost");
    if (!url.pathname.startsWith("/api/import/")) return next();
    try {
      // Other websites open in the same browser must not be able to change the wardrobe.
      if (req.method !== "GET" && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
        return json(res, 403, { error: "Cross-site request refused" });
      }
      if (url.pathname === "/api/import/outfits" && req.method === "GET") {
        return json(res, 200, (await loadOutfits(config)).outfits);
      }
      const outfitDelete = url.pathname.match(/^\/api\/import\/outfits\/([a-z0-9-]+)$/);
      if (outfitDelete && req.method === "DELETE") {
        const collection = await loadOutfits(config);
        const nextOutfits = collection.outfits.filter((outfit) => outfit.id !== outfitDelete[1]);
        if (nextOutfits.length === collection.outfits.length) return json(res, 404, { error: "Outfit not found" });
        await atomicJson(config.outfitsFile, { ...collection, outfits: nextOutfits });
        for (const kind of ["board", "photo"]) await rm(path.join(config.outfitImageDir, `${outfitDelete[1]}-${kind}.png`), { force: true });
        return json(res, 200, { deleted: true, id: outfitDelete[1] });
      }
      if (url.pathname.startsWith(`${OUTFIT_URL}/`) && req.method === "GET") {
        const bytes = await readFile(path.join(config.outfitImageDir, path.basename(url.pathname)));
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "no-cache");
        return res.end(bytes);
      }
      if (url.pathname === "/api/import/inbox" && req.method === "POST") {
        const input = await body(req, 60 * 1024 * 1024);
        const { data } = decodeImage(input);
        const original = path.basename(String(input.name || "photo.jpg")).replace(/[^\w.-]+/g, "_").slice(-80);
        const ending = path.extname(original).toLowerCase();
        if (!PHOTO_EXTENSIONS.has(ending)) throw Object.assign(new Error("That file type isn't a supported photo"), { status: 400 });
        await readPhoto(data, original).catch(() => { throw Object.assign(new Error("That photo could not be read"), { status: 400 }); });
        await mkdir(config.inboxDir, { recursive: true });
        await writeFile(path.join(config.inboxDir, `${path.basename(original, path.extname(original)) || "photo"}-${randomUUID().slice(0, 8)}${ending}`), data);
        return json(res, 201, await setupStatus());
      }
      if (url.pathname === "/api/import/wardrobe" && req.method === "GET") {
        return json(res, 200, withHistory(await loadImported(), await loadWears(config)));
      }
      if (url.pathname === "/api/import/wears" && req.method === "POST") {
        const input = await body(req);
        let entry;
        try { entry = await addWear(config, input); } catch (error) { throw Object.assign(error, { status: 400 }); }
        return json(res, 201, { entry, items: withHistory(await loadImported(), await loadWears(config)) });
      }
      const wearDelete = url.pathname.match(/^\/api\/import\/wears\/([a-f0-9-]{36})$/);
      if (wearDelete && req.method === "DELETE") {
        if (!await removeWear(config, wearDelete[1])) return json(res, 404, { error: "Wear entry not found" });
        return json(res, 200, { items: withHistory(await loadImported(), await loadWears(config)) });
      }
      if (url.pathname === "/api/import/clean" && req.method === "POST") {
        const records = await loadImported();
        for (const record of records) record.inWash = false;
        await atomicJson(importedFile, records);
        return json(res, 200, { items: withHistory(records, await loadWears(config)) });
      }
      if (url.pathname === "/api/import/trips" && req.method === "GET") {
        return json(res, 200, (await loadTrips(config)).trips);
      }
      const tripMatch = url.pathname.match(/^\/api\/import\/trips\/([a-z0-9-]+)$/);
      if (tripMatch && ["PATCH", "DELETE"].includes(req.method)) {
        const collection = await loadTrips(config);
        const trip = collection.trips.find((entry) => entry.id === tripMatch[1]);
        if (!trip) return json(res, 404, { error: "Trip not found" });
        if (req.method === "DELETE") collection.trips = collection.trips.filter((entry) => entry !== trip);
        else {
          const { packed } = await body(req);
          if (!Array.isArray(packed) || !packed.every((key) => typeof key === "string")) throw Object.assign(new Error("packed must be a list"), { status: 400 });
          const valid = new Set([...trip.garmentIds, ...trip.extras.map((_, index) => `extra-${index}`)]);
          trip.packed = [...new Set(packed)].filter((key) => valid.has(key));
        }
        await atomicJson(config.tripsFile, collection);
        return json(res, 200, req.method === "DELETE" ? { deleted: true } : trip);
      }
      if (url.pathname === "/api/import/config" && req.method === "GET") {
        return json(res, 200, await setupStatus());
      }
      const wardrobeEdit = url.pathname.match(/^\/api\/import\/wardrobe\/([\w-]+)$/);
      if (wardrobeEdit && req.method === "PATCH") {
        const input = await body(req);
        const records = await loadImported();
        const record = records.find((entry) => entry.id === wardrobeEdit[1]);
        if (!record) return json(res, 404, { error: "Wardrobe item not found" });
        let details;
        try {
          details = validateDetails({ ...record, ...input });
          if (input.placeholderColors && record.placeholder && details.part === record.part) record.placeholder = placeholderRecipe(record.part, { ...record.placeholder, colors: input.placeholderColors });
        } catch (error) { throw Object.assign(error, { status: 400 }); }
        Object.assign(record, details, { palette: [details.color, details.secondaryColor].filter(Boolean) });
        await atomicJson(importedFile, records);
        await redrawPlaceholder(config, record.id);
        const saved = (await loadImported()).find((entry) => entry.id === record.id);
        return json(res, 200, withHistory([saved], await loadWears(config))[0]);
      }
      const photoMatch = url.pathname.match(/^\/api\/import\/wardrobe\/([\w-]+)\/photo$/);
      if (photoMatch && req.method === "POST") {
        const { use } = await body(req);
        let item;
        try { ({ item } = await usePhoto(config, photoMatch[1], use)); } catch (error) { throw Object.assign(error, { status: error.status || 400 }); }
        return json(res, 200, withHistory([item], await loadWears(config))[0]);
      }
      const wardrobeDeleteMatch = url.pathname.match(/^\/api\/import\/wardrobe\/(import-[a-f0-9-]{36})$/i);
      if (wardrobeDeleteMatch && req.method === "DELETE") {
        const id = wardrobeDeleteMatch[1];
        const records = await loadImported();
        const next = records.filter((record) => record.id !== id);
        if (next.length === records.length) return json(res, 404, { error: "Imported wardrobe item not found" });
        await atomicJson(importedFile, next);
        await removePhotos(config, id);
        return json(res, 200, { deleted: true, id });
      }
      const libraryAssetMatch = url.pathname.match(/^\/api\/import\/library\/([\w.-]+)$/i);
      if (libraryAssetMatch && req.method === "GET") {
        const file = path.join(libraryAssetDir, path.basename(libraryAssetMatch[1]));
        await stat(file);
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "no-cache");
        return res.end(await readFile(file));
      }
      const assetMatch = url.pathname.match(/^\/api\/import\/assets\/([a-f0-9-]{36})\/([\w.-]+)$/i);
      if (assetMatch && req.method === "GET") {
        const file = path.join(jobsDir, assetMatch[1], path.basename(assetMatch[2]));
        await stat(file);
        res.setHeader("Content-Type", file.endsWith(".svg") ? "image/svg+xml" : "image/png");
        res.setHeader("Cache-Control", "no-store");
        return res.end(await readFile(file));
      }
      if (url.pathname === API_ROOT && req.method === "POST") {
        const setup = await setupStatus();
        if (setup.mode === "inbox") return json(res, 409, { error: "No API key is set, so photos go to the inbox for Claude instead." });
        const input = await body(req, 60 * 1024 * 1024);
        const image = decodeImage(input);
        const normalizedImage = await readPhoto(image.data).catch(() => { throw Object.assign(new Error("That photo could not be read"), { status: 400 }); });
        let detected;
        try { detected = (await detectClothing(settings(), normalizedImage)).map(normalizeMetadata); }
        catch (error) { throw Object.assign(error, { status: 502 }); }
        const jobs = [];
        for (const metadata of detected) {
          const id = randomUUID();
          const dir = path.join(jobsDir, id); await mkdir(dir, { recursive: true });
          const originalFile = "original.png";
          const cropFile = "crop.png";
          const croppedImage = await cropDetectedItem(normalizedImage, metadata.boundingBox);
          await writeFile(path.join(dir, originalFile), normalizedImage);
          await writeFile(path.join(dir, cropFile), croppedImage);
          const now = new Date().toISOString();
          const cropStage = { ...stageState(), status: "review", assetUrl: `${ASSET_ROOT}/${id}/${cropFile}`, updatedAt: now };
          const job = { id, status: "active", metadata, stages: { crop: cropStage, garment: stageState() }, createdAt: now, updatedAt: now, internal: { originalFile, cropFile, originalMime: "image/png" } };
          job.originalAssetUrl = `${ASSET_ROOT}/${id}/${originalFile}`;
          await saveJob(job); jobs.push(publicJob(job));
        }
        return json(res, 202, { jobs, noClothingDetected: jobs.length === 0 });
      }
      if (url.pathname === API_ROOT && req.method === "GET") {
        const ids = await readdir(jobsDir).catch(() => []);
        const loadedJobs = (await Promise.all(ids.map((id) => loadJob(id)))).filter(Boolean);
        const hiddenJobs = loadedJobs.filter((job) => job.status === "complete" || job.stages.crop?.status === "rejected" || job.stages.garment.status === "rejected");
        await Promise.all(hiddenJobs.map((job) => rm(path.join(jobsDir, job.id), { recursive: true, force: true })));
        const jobs = loadedJobs.filter((job) => !hiddenJobs.includes(job)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return json(res, 200, jobs.map(publicJob));
      }
      const match = url.pathname.match(/^\/api\/import\/jobs\/([a-f0-9-]{36})(?:\/(.*))?$/i);
      if (!match) return json(res, 404, { error: "Not found" });
      const job = await loadJob(match[1]);
      if (!job) return json(res, 404, { error: "Job not found" });
      const action = match[2] || "";
      if (!action && req.method === "GET") return json(res, 200, publicJob(job));
      if (!action && req.method === "DELETE") {
        await rm(path.join(jobsDir, job.id), { recursive: true, force: true });
        return json(res, 200, { deleted: true, id: job.id });
      }
      if (action === "metadata" && (req.method === "PATCH" || req.method === "PUT")) {
        const input = await body(req);
        if (!input.metadata || typeof input.metadata !== "object" || Array.isArray(input.metadata)) throw Object.assign(new Error("metadata must be an object"), { status: 400 });
        job.metadata = normalizeMetadata({ ...job.metadata, ...input.metadata }); await saveJob(job);
        return json(res, 200, publicJob(job));
      }
      const stageMatch = action.match(/^stages\/(crop|garment)\/(approve|reject|regenerate)$/);
      if (stageMatch && req.method === "POST") {
        const [, stageName, decision] = stageMatch;
        if (!STAGES.has(stageName)) throw Object.assign(new Error("Invalid stage"), { status: 400 });
        if (decision === "regenerate") {
          if (stageName === "crop") throw Object.assign(new Error("Upload the image again to create new crops"), { status: 400 });
          job.stages[stageName].status = "queued";
          job.stages[stageName].decision = null;
          await saveJob(job);
          void generate(job, stageName);
          return json(res, 202, publicJob(job));
        }
        if (!DECISIONS.has(decision) || job.stages[stageName].status !== "review") throw Object.assign(new Error("Stage is not ready for review"), { status: 409 });
        const previousStatus = job.stages[stageName].status;
        const previousDecision = job.stages[stageName].decision;
        const previousJobStatus = job.status;
        job.stages[stageName].decision = decision === "approve" ? "approved" : "rejected";
        job.stages[stageName].status = job.stages[stageName].decision;
        job.stages[stageName].error = null;
        job.stages[stageName].updatedAt = new Date().toISOString();
        const startGarment = stageName === "crop" && decision === "approve" && job.stages.garment.status === "pending";
        if (stageName === "garment" && decision === "approve") job.status = "complete";
        await saveJob(job);
        if (decision === "approve" && stageName !== "crop") {
          try {
            await persistImported(job);
          } catch (error) {
            job.stages[stageName].status = previousStatus;
            job.stages[stageName].decision = previousDecision;
            job.status = previousJobStatus;
            await saveJob(job);
            throw error;
          }
        }
        if (decision === "reject") await rm(path.join(jobsDir, job.id), { recursive: true, force: true });
        if (startGarment) void generate(job, "garment");
        const response = publicJob(job);
        if (job.status === "complete") await rm(path.join(jobsDir, job.id), { recursive: true, force: true });
        return json(res, 200, response);
      }
      return json(res, 404, { error: "Not found" });
    } catch (error) {
      const statusCode = error.code === "ENOENT" ? 404 : error.status || 500;
      return json(res, statusCode, { error: statusCode === 500 ? "Internal server error" : error.code === "ENOENT" ? "Not found" : error.message, ...(process.env.NODE_ENV === "development" && statusCode === 500 ? { detail: error.message } : {}) });
    }
  }

  return {
    name: "wardrobe-import-job-api",
    apply: "serve",
    async configResolved() {
      config = settings();
      ({ jobsDir, libraryFile: importedFile, importedDir: libraryAssetDir } = config);
      await mkdir(jobsDir, { recursive: true });
      await mkdir(libraryAssetDir, { recursive: true });
      const ids = await readdir(jobsDir).catch(() => []);
      for (const id of ids) {
        const job = await loadJob(id);
        if (!job) continue;
        if (job.status === "complete") {
          try {
            await persistImported(job);
            await rm(path.join(jobsDir, job.id), { recursive: true, force: true });
          } catch (error) {
            job.status = "active";
            job.stages.garment.status = "review";
            job.stages.garment.decision = null;
            job.stages.garment.error = null;
            await saveJob(job);
          }
          continue;
        }
        if (job.stages.crop?.status === "rejected" || job.stages.garment.status === "rejected") {
          await rm(path.join(jobsDir, job.id), { recursive: true, force: true });
          continue;
        }
        if (job.stages.crop && job.stages.crop.status !== "approved") continue;
        if (["processing", "queued"].includes(job.stages.garment.status)) {
          job.stages.garment.status = "pending";
          await saveJob(job);
          void generate(job, "garment");
        }
      }
    },
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}
