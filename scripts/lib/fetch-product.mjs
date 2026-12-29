import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const AGENT = "wardrobe-claude/1.2 (personal wardrobe; +https://github.com/Somanyloopholes/wardrobe-claude)";
const MAX_PAGE = 8 * 1024 * 1024;
const MAX_IMAGE = 25 * 1024 * 1024;
const MAX_IMAGES = 8;

// A link found on the web must never reach this computer or its home network.
const blocked = new BlockList();
for (const [address, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) blocked.addSubnet(address, bits, "ipv4");
for (const [address, bits] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) blocked.addSubnet(address, bits, "ipv6");

export async function checkAddress(url, lookup = dnsLookup) {
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only http and https links work");
  if (url.username || url.password) throw new Error("Links with a sign-in in them are not allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true }).catch(() => { throw new Error(`${host} could not be found`); });
  for (const { address, family } of addresses) {
    const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (blocked.check(mapped ? mapped[1] : address, mapped || family === 4 ? "ipv4" : "ipv6")) throw new Error(`${host} is a private address`);
  }
}

async function download(address, accept, limit, lookup) {
  let url = new URL(address);
  for (let hop = 0; hop < 6; hop += 1) {
    await checkAddress(url, lookup);
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(25000), headers: { "User-Agent": AGENT, Accept: accept } });
    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) { url = new URL(response.headers.get("location"), url); continue; }
    if ([401, 403, 429, 451].includes(response.status)) throw Object.assign(new Error(`${url.hostname} doesn't allow automated downloads (${response.status})`), { refused: true });
    if (!response.ok) throw new Error(`${url.hostname} answered ${response.status}`);
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > limit) throw new Error(`${url.hostname}: the file is too large`);
      chunks.push(chunk);
    }
    return { url, type: (response.headers.get("content-type") || "").toLowerCase(), bytes: Buffer.concat(chunks) };
  }
  throw new Error("Too many redirects");
}

const decode = (text) => text.replace(/&(amp|quot|lt|gt|#39|#x27|#x2F);/gi, (_, name) => ({ amp: "&", quot: '"', lt: "<", gt: ">", "#39": "'", "#x27": "'", "#x2f": "/" })[name.toLowerCase()]);

/** Product name, brand, color, price and images that a shop page declares about itself. */
export function readProductPage(html, base) {
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const content = tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1];
    if (key && content) (meta[key] ||= []).push(decode(content));
  }
  const products = [];
  const visit = (node, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 6) return;
    if (Array.isArray(node)) { node.forEach((entry) => visit(entry, depth + 1)); return; }
    if ([node["@type"]].flat().some((type) => /^(Product|ProductGroup|IndividualProduct)$/.test(type))) products.push(node);
    visit(node["@graph"], depth + 1);
    visit(node.mainEntity, depth + 1);
    visit(node.hasVariant, depth + 1);
  };
  for (const [, body] of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(body.trim())); } catch { /* Shops often ship broken metadata. */ }
  }
  const imageOf = (value) => [value].flat().map((entry) => (typeof entry === "string" ? entry : entry?.contentUrl || entry?.url)).filter((entry) => typeof entry === "string");
  const images = [];
  for (const candidate of [...products.flatMap((product) => imageOf(product.image)), ...(meta["og:image"] || []), ...(meta["og:image:secure_url"] || []), ...(meta["twitter:image"] || [])]) {
    try {
      const url = new URL(decode(candidate), base).href;
      if (/^https?:/.test(url) && !images.includes(url)) images.push(url);
    } catch { /* Not a usable link. */ }
  }
  const [product = {}] = products;
  const text = (value) => (typeof value === "string" || typeof value === "number" ? decode(String(value)).replace(/\s+/g, " ").trim().slice(0, 160) || null : null);
  return {
    name: text(product.name) || text(meta["og:title"]?.[0]) || text(html.match(/<title[^>]*>([^<]*)</i)?.[1]),
    brand: text(product.brand?.name ?? product.brand),
    color: text(product.color),
    images: images.slice(0, MAX_IMAGES),
  };
}

/** Download the images behind a product page or a direct image link. */
export async function fetchProduct(address, { lookup } = {}) {
  let start;
  try { start = new URL(address); } catch { throw new Error(`Not a link: ${address}`); }
  const first = await download(start, "text/html,image/*;q=0.9", MAX_IMAGE, lookup);
  if (first.type.startsWith("image/")) return { page: start.href, product: null, images: [{ url: first.url.href, bytes: first.bytes }], problems: [] };
  if (!first.type.includes("html") || first.bytes.length > MAX_PAGE) throw new Error(`${start.hostname}: that link is neither a web page nor an image`);
  const product = readProductPage(first.bytes.toString("utf8"), first.url);
  if (!product.images.length) throw new Error(`${start.hostname}: no product photos are listed on that page`);
  const images = [];
  const problems = [];
  for (const url of product.images) {
    try {
      const image = await download(url, "image/*", MAX_IMAGE, lookup);
      if (!image.type.startsWith("image/")) throw new Error("not an image");
      images.push({ url, bytes: image.bytes });
    } catch (error) { problems.push(`${url}: ${error.message}`); }
  }
  if (!images.length) throw new Error(`${start.hostname}: its photos could not be downloaded. ${problems[0]}`);
  return { page: start.href, product: { name: product.name, brand: product.brand, color: product.color }, images, problems };
}
