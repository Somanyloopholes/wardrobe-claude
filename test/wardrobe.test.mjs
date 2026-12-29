import assert from "node:assert/strict";
import { test } from "node:test";
import { localPath, outfitKey, stableUuid, validateDetails, validateOutfit } from "../scripts/lib/library.mjs";
import { cropRegion, removeSpecks } from "../scripts/lib/segment.mjs";
import { addWear, outfitWarnings, removeWear, similarPieces, wardrobeStats, withHistory } from "../scripts/lib/history.mjs";
import { checkAddress, fetchProduct, readProductPage } from "../scripts/lib/fetch-product.mjs";
import { findPlace, forecast } from "../scripts/lib/weather.mjs";
import { atomicJson, daysBetween, isDate, loadLibrary, today } from "../scripts/lib/library.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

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
  assert.deepEqual(validateDetails({ name: " Tee ", part: "upperbody", color: "#ABCDEF", tags: ["Plain", "plain", 3] }), { name: "Tee", part: "upperbody", color: "#abcdef", secondaryColor: null, tags: ["plain"], price: null, inWash: false });
  assert.throws(() => validateDetails({ name: "Tee", part: "shoes", color: "#abcdef", price: "-3" }), /price/);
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

test("dates", () => {
  assert.ok(isDate("2028-02-29"));
  assert.ok(!isDate("2027-02-29"));
  assert.equal(daysBetween("2026-03-07", "2026-03-09"), 2);
  assert.equal(today(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

const log = { entries: [
  { id: "1", date: "2026-01-01", garmentIds: ["tee", "jeans"] },
  { id: "2", date: "2026-03-01", garmentIds: ["tee", "jeans"] },
  { id: "3", date: "2026-03-01", garmentIds: ["tee"] },
] };

test("wears count days, and cost per wear follows", () => {
  const [tee, coat] = withHistory([{ id: "tee", price: 30, addedAt: "2025-12-01" }, { id: "coat", price: 90, addedAt: "2025-12-01" }], log, "2026-03-05");
  assert.deepEqual([tee.wears, tee.lastWorn, tee.idleDays, tee.costPerWear], [2, "2026-03-01", 4, 15]);
  assert.deepEqual([coat.wears, coat.lastWorn, coat.idleDays, coat.costPerWear], [0, null, 94, null]);
});

test("a new piece is not called unworn, and thin history is flagged", () => {
  const stats = wardrobeStats([{ id: "new", name: "New", part: "shoes", addedAt: "2026-03-01" }, { id: "old", name: "Old", part: "shoes", addedAt: "2025-12-01" }], log, { on: "2026-03-05" });
  assert.deepEqual(stats.unworn.map((piece) => piece.id), ["old"]);
  assert.equal(stats.enoughHistory, true);
  assert.equal(wardrobeStats([], { entries: [] }, { on: "2026-03-05" }).enoughHistory, false);
});

test("warns about laundry and recent repeats", () => {
  const garments = [{ id: "jeans", name: "Jeans" }, { id: "tee", name: "Tee", inWash: true }];
  assert.deepEqual(outfitWarnings(garments, log, "2026-03-02"), ["Tee is in the wash", "same outfit worn yesterday"]);
  assert.deepEqual(outfitWarnings(garments.slice(0, 1), log, "2026-03-02"), []);
});

test("similar pieces are the same category, closest color first", () => {
  const items = [{ id: "a", part: "upperbody", color: "#ffffff" }, { id: "b", part: "upperbody", color: "#101010" }, { id: "c", part: "shoes", color: "#000000" }];
  assert.deepEqual(similarPieces({ part: "upperbody", color: "#000000" }, items).map((item) => item.id), ["b", "a"]);
});

test("logging a wear: once per day, optional wash, undo", async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "wardrobe-test-"));
  const config = Object.fromEntries(["library", "outfits", "wears", "trips"].map((name) => [`${name}File`, path.join(folder, `${name}.json`)]));
  try {
    await atomicJson(config.libraryFile, library);
    const first = await addWear(config, { garmentIds: ["tee", "jeans"], wash: true });
    assert.equal((await addWear(config, { garmentIds: ["jeans", "tee"] })).alreadyLogged, true);
    assert.deepEqual((await loadLibrary(config)).filter((item) => item.inWash).map((item) => item.id), ["tee", "jeans"]);
    await assert.rejects(addWear(config, { garmentIds: ["tee"], date: "2999-01-01" }), /future/);
    await assert.rejects(addWear(config, { garmentIds: ["nope"] }), /not in the wardrobe/);
    assert.equal(await removeWear(config, first.id), true);
    assert.equal(await removeWear(config, first.id), false);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("weather: places narrow by state, and missing days are not invented", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).includes("geocoding")) return Response.json({ results: [
      { name: "Portland", admin1: "Oregon", country: "United States", country_code: "US", latitude: 45, longitude: -122 },
      { name: "Portland", admin1: "Maine", country: "United States", country_code: "US", latitude: 43, longitude: -70 },
    ] });
    return Response.json({ daily: { time: ["2026-01-01"], weather_code: [73], temperature_2m_max: [30.6], temperature_2m_min: [18.2], apparent_temperature_max: [22], apparent_temperature_min: [8], precipitation_probability_max: [80], snowfall_sum: [1.2], wind_speed_10m_max: [15] } });
  });
  const place = await findPlace("Portland, ME");
  assert.equal(place.name, "Portland, Maine, United States");
  assert.equal(place.unit, "F");
  await assert.rejects(findPlace("Portland, France"), /No match/);
  const result = await forecast(place, { start: "2026-01-01", end: "2026-01-02" });
  assert.deepEqual(result.unavailable, ["2026-01-02"]);
  assert.deepEqual([result.days[0].conditions, result.days[0].high, result.days[0].snow], ["snow", 31, true]);
});

test("product pages: finds the product's own photos", () => {
  const html = `<title>Shop</title><meta property="og:image" content="/img/a.jpg?w=1&amp;h=2"><script type="application/ld+json">{broken</script>
    <script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["Product"],"name":"Cord &amp; Sherpa Jacket","brand":{"name":"Acme"},"color":"Rust","image":[{"url":"https://cdn.example/1.jpg"},"javascript:alert(1)","https://cdn.example/1.jpg"]}]}</script>`;
  assert.deepEqual(readProductPage(html, new URL("https://shop.example/p/1")), { name: "Cord & Sherpa Jacket", brand: "Acme", color: "Rust", images: ["https://cdn.example/1.jpg", "https://shop.example/img/a.jpg?w=1&h=2"] });
});

test("links can't reach this computer or its network", async () => {
  const to = (address, family = 4) => async () => [{ address, family }];
  for (const link of ["http://127.0.0.1:5173/", "http://192.168.1.1/", "http://169.254.169.254/latest", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://2130706433/", "file:///etc/passwd", "http://user:pw@8.8.8.8/"]) await assert.rejects(checkAddress(new URL(link)), link);
  await assert.rejects(checkAddress(new URL("https://shop.example"), to("10.0.0.5")), /private/);
  await assert.rejects(checkAddress(new URL("https://shop.example"), to("fd00::1", 6)), /private/);
  await checkAddress(new URL("https://shop.example"), to("93.184.216.34"));
});

test("a shop that refuses is reported, and redirects to a private address are stopped", async (t) => {
  const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const mock = t.mock.method(globalThis, "fetch", async () => new Response("no", { status: 403 }));
  await assert.rejects(fetchProduct("https://shop.example/p", { lookup }), (error) => error.refused === true);
  mock.mock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/secret" } }));
  await assert.rejects(fetchProduct("https://shop.example/p", { lookup }), /private/);
});
