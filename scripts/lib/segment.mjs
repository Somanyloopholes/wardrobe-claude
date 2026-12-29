import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";

const RELEASE = "https://github.com/danielgatis/rembg/releases/download/v0.0.0";
const SIZE = 1024;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export const MODELS = {
  flat: { file: "isnet-general-use.onnx", bytes: 178648008, sha256: "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a" },
  encoder: { file: "vit_b-encoder-quant.onnx", bytes: 99827815, sha256: "cf99a3b79eea0ac4f7c9b06cdce5b2763ff41a3f631213c748d497cba233df6a" },
  decoder: { file: "vit_b-decoder-quant.onnx", bytes: 8742591, sha256: "40b02c2f694bb87b8360bb04ad8aaa84eab9673f4092b4911e0513890812b42e" },
};

async function sha256(file) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

export async function hasModel(name, dir) {
  try { return (await stat(path.join(dir, MODELS[name].file))).size === MODELS[name].bytes; }
  catch { return false; }
}

/** Download a model once, and refuse it unless its checksum matches. */
export async function ensureModel(name, dir, log = () => {}) {
  const model = MODELS[name];
  const target = path.join(dir, model.file);
  if (await hasModel(name, dir)) return target;
  await mkdir(dir, { recursive: true });
  log(`Downloading ${model.file} (${Math.round(model.bytes / 1e6)} MB, one time)`);
  const temporary = `${target}.${process.pid}.part`;
  try {
    const response = await fetch(`${RELEASE}/${model.file}`);
    if (!response.ok || !response.body) throw new Error(`Model download failed (${response.status}): ${RELEASE}/${model.file}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary));
    const actual = await sha256(temporary);
    if (actual !== model.sha256) throw new Error(`Checksum mismatch for ${model.file}; the download was discarded`);
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  return target;
}

const sessions = new Map();
async function session(name, dir, log) {
  const key = `${dir}:${name}`;
  if (!sessions.has(key)) {
    sessions.set(key, (async () => {
      const ort = (await import("onnxruntime-node")).default;
      return { ort, run: await ort.InferenceSession.create(await ensureModel(name, dir, log)) };
    })().catch((error) => { sessions.delete(key); throw error; }));
  }
  return sessions.get(key);
}

/** Subject mask for one item on its own against a background. 0..255 per pixel. */
async function flatMask(crop, width, height, dir, log) {
  const { ort, run } = await session("flat", dir, log);
  const pixels = await sharp(crop).removeAlpha().resize(SIZE, SIZE, { fit: "fill" }).raw().toBuffer();
  let peak = 1;
  for (const value of pixels) if (value > peak) peak = value;
  const plane = SIZE * SIZE;
  const input = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i += 1) for (let c = 0; c < 3; c += 1) input[c * plane + i] = pixels[i * 3 + c] / peak - 0.5;
  const output = await run.run({ [run.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]) });
  const values = output[run.outputNames[0]].data;
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) { if (value < low) low = value; if (value > high) high = value; }
  const mask = Buffer.alloc(plane);
  for (let i = 0; i < plane; i += 1) mask[i] = Math.round(((values[i] - low) / Math.max(1e-6, high - low)) * 255);
  return sharp(mask, { raw: { width: SIZE, height: SIZE, channels: 1 } }).resize(width, height, { fit: "fill", kernel: "cubic" }).toColourspace("b-w").raw().toBuffer();
}

/** Segment Anything mask, steered by a box and keep/drop points in crop pixels. */
async function pointedMask(crop, width, height, { box, keep, drop }, dir, log) {
  const encoder = await session("encoder", dir, log);
  const decoder = await session("decoder", dir, log);
  const { ort } = encoder;
  const scale = SIZE / Math.max(width, height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const pixels = await sharp(crop).removeAlpha().resize(w, h, { fit: "fill" }).raw().toBuffer();
  const mean = [123.675, 116.28, 103.53];
  const deviation = [58.395, 57.12, 57.375];
  const plane = SIZE * SIZE;
  const input = new Float32Array(plane * 3);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) for (let c = 0; c < 3; c += 1) {
    input[c * plane + y * SIZE + x] = (pixels[(y * w + x) * 3 + c] - mean[c]) / deviation[c];
  }
  const embedded = await encoder.run.run({ x: new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]) });
  const coords = [];
  const labels = [];
  const push = ([x, y], label) => { coords.push(x * (w / width), y * (h / height)); labels.push(label); };
  for (const point of keep) push(point, 1);
  for (const point of drop) push(point, 0);
  push([box[0], box[1]], 2);
  push([box[2], box[3]], 3);
  const decode = (previous) => decoder.run.run({
    image_embeddings: embedded.image_embeddings,
    point_coords: new ort.Tensor("float32", Float32Array.from(coords), [1, labels.length, 2]),
    point_labels: new ort.Tensor("float32", Float32Array.from(labels), [1, labels.length]),
    mask_input: previous || new ort.Tensor("float32", new Float32Array(256 * 256), [1, 1, 256, 256]),
    has_mask_input: new ort.Tensor("float32", Float32Array.of(previous ? 1 : 0), [1]),
    orig_im_size: new ort.Tensor("float32", Float32Array.of(SIZE, SIZE), [2]),
  });
  const first = await decode(null);
  const refined = await decode(first.low_res_masks);
  // Read the 256px logits, not the "masks" output: this export hard-codes one
  // photo shape into its final resize, which stretches every other shape.
  const logits = refined.low_res_masks.data;
  const lowWidth = Math.max(1, Math.round(w / 4));
  const lowHeight = Math.max(1, Math.round(h / 4));
  const low = Buffer.alloc(lowWidth * lowHeight);
  for (let y = 0; y < lowHeight; y += 1) for (let x = 0; x < lowWidth; x += 1) {
    low[y * lowWidth + x] = clamp(Math.round((logits[y * 256 + x] / 16 + 0.5) * 255), 0, 255);
  }
  // Upscale the smooth field first, then sharpen it into an edge. The steep
  // slope keeps low-confidence fabric solid instead of half transparent.
  const field = await sharp(low, { raw: { width: lowWidth, height: lowHeight, channels: 1 } })
    .blur(0.6).resize(width, height, { fit: "fill", kernel: "cubic" }).toColourspace("b-w").raw().toBuffer();
  const mask = Buffer.alloc(width * height);
  for (let i = 0; i < mask.length; i += 1) mask[i] = clamp(Math.round((field[i] - 126) * 20 + 128), 0, 255);
  return mask;
}

/** Drop stray specks, keeping every piece of at least 4% of the largest (a pair of shoes is two pieces). */
export function removeSpecks(mask, width, height, share = 0.04) {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  const pieces = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (seen[start] || mask[start] < 128) continue;
    const members = [];
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const at = stack[--top];
      members.push(at);
      const x = at % width;
      const visit = (next) => { if (!seen[next] && mask[next] >= 128) { seen[next] = 1; stack[top++] = next; } };
      if (x > 0) visit(at - 1);
      if (x < width - 1) visit(at + 1);
      if (at >= width) visit(at - width);
      if (at < mask.length - width) visit(at + width);
    }
    pieces.push(members);
  }
  if (!pieces.length) return { mask: Buffer.alloc(mask.length), pieces: 0 };
  const largest = pieces.reduce((best, piece) => Math.max(best, piece.length), 0);
  const kept = pieces.filter((piece) => piece.length >= largest * share);
  const near = new Uint8Array(mask.length);
  for (const piece of kept) for (const at of piece) {
    const x = at % width;
    const y = (at - x) / width;
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < width && ny < height) near[ny * width + nx] = 1;
    }
  }
  const output = Buffer.alloc(mask.length);
  for (let i = 0; i < mask.length; i += 1) output[i] = near[i] ? mask[i] : 0;
  fillPinholes(output, width, height, largest * 0.004);
  return { mask: output, pieces: kept.length };
}

/** Close enclosed gaps too small to be real openings, such as buttons and badges. */
function fillPinholes(mask, width, height, limit) {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  for (let start = 0; start < mask.length; start += 1) {
    if (seen[start] || mask[start] >= 200) continue;
    const members = [];
    let open = false;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const at = stack[--top];
      members.push(at);
      const x = at % width;
      if (x === 0 || x === width - 1 || at < width || at >= mask.length - width) open = true;
      const visit = (next) => { if (!seen[next] && mask[next] < 200) { seen[next] = 1; stack[top++] = next; } };
      if (x > 0) visit(at - 1);
      if (x < width - 1) visit(at + 1);
      if (at >= width) visit(at - width);
      if (at < mask.length - width) visit(at + width);
    }
    if (!open && members.length <= limit) for (const at of members) mask[at] = 255;
  }
}

/** Crop rectangle, in pixels, around a 0..1000 box with breathing room. */
export function cropRegion(box, width, height, padding = 0.1) {
  const left = (box.x / 1000) * width;
  const top = (box.y / 1000) * height;
  const boxWidth = (box.width / 1000) * width;
  const boxHeight = (box.height / 1000) * height;
  const pad = Math.max(8, Math.max(boxWidth, boxHeight) * padding);
  const x0 = clamp(Math.floor(left - pad), 0, width - 1);
  const y0 = clamp(Math.floor(top - pad), 0, height - 1);
  const x1 = clamp(Math.ceil(left + boxWidth + pad), x0 + 1, width);
  const y1 = clamp(Math.ceil(top + boxHeight + pad), y0 + 1, height);
  return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * Cut one garment out of a photo.
 * method "flat": the item is alone on a background. "point": Segment Anything,
 * steered by the box and points; for worn, overlapping or crowded items.
 * Coordinates are 0..1000 across the whole upright photo.
 */
export async function cutOut(photo, { box, method = "flat", keep = [], drop = [], modelsDir, log }) {
  const upright = await sharp(photo).rotate().toColorspace("srgb").png().toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  const region = cropRegion(box, width, height);
  let cropImage = sharp(upright.data).extract(region);
  const limit = 2048;
  const shrink = Math.min(1, limit / Math.max(region.width, region.height));
  const cropWidth = Math.max(1, Math.round(region.width * shrink));
  const cropHeight = Math.max(1, Math.round(region.height * shrink));
  if (shrink < 1) cropImage = cropImage.resize(cropWidth, cropHeight, { fit: "fill" });
  const crop = await cropImage.removeAlpha().png().toBuffer();
  const local = ([x, y]) => [((x / 1000) * width - region.left) * shrink, ((y / 1000) * height - region.top) * shrink];
  const raw = method === "point"
    ? await pointedMask(crop, cropWidth, cropHeight, {
      box: [...local([box.x, box.y]), ...local([box.x + box.width, box.y + box.height])],
      keep: keep.map(local),
      drop: drop.map(local),
    }, modelsDir, log)
    : await flatMask(crop, cropWidth, cropHeight, modelsDir, log);
  const { mask, pieces } = removeSpecks(raw, cropWidth, cropHeight);
  let covered = 0;
  let edge = 0;
  for (let i = 0; i < mask.length; i += 1) {
    if (mask[i] < 128) continue;
    covered += 1;
    const x = i % cropWidth;
    if (x === 0 || x === cropWidth - 1 || i < cropWidth || i >= mask.length - cropWidth) edge += 1;
  }
  const png = await sharp(crop).joinChannel(mask, { raw: { width: cropWidth, height: cropHeight, channels: 1 } }).png().toBuffer();
  return { png, crop, coverage: covered / mask.length, touchesEdge: edge / (2 * (cropWidth + cropHeight)), pieces };
}
