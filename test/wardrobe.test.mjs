import assert from "node:assert/strict";
import { test } from "node:test";
import { localPath, outfitKey, stableUuid, validateDetails, validateOutfit } from "../scripts/lib/library.mjs";
import { cropRegion, removeSpecks } from "../scripts/lib/segment.mjs";
import { buildGarmentPrompt, processChromaBackground } from "../scripts/import-job-api.mjs";
import sharp from "sharp";

const library = [["tee", "upperbody"], ["tee2", "upperbody"], ["jeans", "lowerbody"], ["dress", "wholebody"], ["coat", "wholebody_up"], ["boots", "shoes"]].map(([id, part]) => ({ id, part, name: id }));
const outfit = (...garmentIds) => ({ id: "look", name: "Look", garmentIds });

test("accepts separates and a dress", () => {
  assert.equal(validateOutfit(outfit("tee", "jeans", "coat", "boots"), library).length, 4);
  assert.equal(validateOutfit(outfit("dress", "coat"), library).length, 2);
});

test("refuses incomplete, doubled or unknown pieces", () => {
  assert.throws(() => validateOutfit(outfit("tee"), library), /one top and one bottom/);
  assert.throws(() => validateOutfit(outfit("tee", "tee2", "jeans"), library), /one top and one bottom/);
  assert.throws(() => validateOutfit(outfit("tee", "tee", "jeans"), library), /listed twice/);
  assert.throws(() => validateOutfit(outfit("nope"), library), /not in the wardrobe/);
});

test("outfit identity ignores order", () => assert.equal(outfitKey(["b", "a"]), outfitKey(["a", "b"])));

test("details are cleaned and checked", () => {
  assert.deepEqual(validateDetails({ name: " Tee ", part: "upperbody", color: "#ABCDEF", tags: ["Plain", "plain", 3] }), { name: "Tee", part: "upperbody", color: "#abcdef", secondaryColor: null, tags: ["plain"] });
  assert.throws(() => validateDetails({ name: "Tee", part: "hat", color: "#abcdef" }), /part must be/);
  assert.throws(() => validateDetails({ name: "Tee", part: "shoes", color: "red" }), /color must/);
});

test("same bytes give the same id", () => assert.equal(stableUuid(Buffer.from("a")), stableUuid(Buffer.from("a"))));

test("image links cannot leave the data folder", () => {
  const config = { importedDir: "/data/imported", outfitImageDir: "/data/outfit-images" };
  assert.equal(localPath(config, "/api/import/library/../../secret"), null);
  assert.equal(localPath(config, "/etc/passwd"), null);
});

test("crop stays inside the photo", () => {
  assert.deepEqual(cropRegion({ x: 0, y: 0, width: 1000, height: 1000 }, 400, 300), { left: 0, top: 0, width: 400, height: 300 });
});

test("specks go, pairs stay, pinholes close", () => {
  const width = 60;
  const mask = Buffer.alloc(width * 40);
  const fill = (x0, y0, x1, y1, value) => { for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) mask[y * width + x] = value; };
  fill(5, 5, 25, 35, 255);
  fill(35, 5, 55, 35, 255);
  fill(28, 20, 30, 22, 255);
  mask[15 * width + 15] = 0;
  const result = removeSpecks(mask, width, 40);
  assert.equal(result.pieces, 2);
  assert.equal(result.mask[21 * width + 29], 0);
  assert.equal(result.mask[15 * width + 15], 255);
});

test("chroma cleanup for redrawn garments still works", async () => {
  const image = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#00ff00" } }).composite([{ input: { create: { width: 90, height: 90, channels: 3, background: "#aa2222" } }, left: 55, top: 55 }]).png().toBuffer();
  const { bytes } = await processChromaBackground(image, "#00ff00");
  const { channels } = await sharp(bytes).stats();
  assert.equal(channels[3].min, 0);
  assert.equal(channels[3].max, 255);
  assert.match(buildGarmentPrompt({ name: "Tee" }), /Tee/);
});
