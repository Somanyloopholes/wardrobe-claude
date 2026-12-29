import sharp from "sharp";
import { PARTS } from "./library.mjs";

const VISION_PROMPT = `Identify every distinct wearable item in this photo that belongs in a wardrobe catalog. The photo may show one item laid flat or hanging, several items, or a person wearing them. Ignore the person and anything that is not clothing, shoes or an accessory.

Return one record per physical item. A pair of shoes is one item. All coordinates are integers from 0 to 1000 across the whole image, measured from the top left.
- box: tight around only that item.
- keep: one to three points that are clearly on that item's own fabric, spread out. On a patterned or printed item, put points on both the background color and the print.
- drop: up to three points inside or next to the box that are NOT the item, such as skin, a hand, a hanger or another garment. Use an empty list if there are none.
- part: upperbody for tops, wholebody_up for jackets and coats, wholebody for dresses and jumpsuits, lowerbody for trousers, shorts and skirts, shoes, or accessories_up for hats, bags, belts, scarves and the rest.
- color and secondaryColor: six-digit hex. secondaryColor is null unless there is a clearly distinct second color.
- tags: one to four short lowercase details you can actually see. Do not guess brand, fabric or size.`;

const integer = { type: "integer" };
const point = { type: "object", additionalProperties: false, properties: { x: integer, y: integer }, required: ["x", "y"] };
// Only keywords both providers accept. Ranges are enforced in code, not here.
const VISION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "part", "color", "secondaryColor", "tags", "box", "keep", "drop"],
        properties: {
          name: { type: "string" },
          part: { type: "string", enum: Object.keys(PARTS) },
          color: { type: "string" },
          secondaryColor: { type: ["string", "null"] },
          tags: { type: "array", items: { type: "string" } },
          box: { type: "object", additionalProperties: false, properties: { x: integer, y: integer, width: integer, height: integer }, required: ["x", "y", "width", "height"] },
          keep: { type: "array", items: point },
          drop: { type: "array", items: point },
        },
      },
    },
  },
};

async function request(url, options, label) {
  const response = await fetch(url, options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${label}: ${result.error?.message || `request failed (${response.status})`}`);
  return result;
}

function parseItems(text, label) {
  if (!text) throw new Error(`${label} returned no result`);
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed.items)) throw new Error(`${label} returned an invalid clothing list`);
  return parsed.items.slice(0, 20);
}

/** Find clothing in one photo for the web importer. Claude is used when both keys are set. */
export async function detectClothing(config, png) {
  const image = (await sharp(png).resize(1568, 1568, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer()).toString("base64");
  if (config.anthropicKey) {
    const result = await request("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": config.anthropicKey, "anthropic-version": "2026-10-21", "content-type": "application/json" },
      body: JSON.stringify({
        model: config.anthropicModel,
        max_tokens: 8000,
        messages: [{ role: "user", content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
          { type: "text", text: VISION_PROMPT },
        ] }],
        output_config: { format: { type: "json_schema", schema: VISION_SCHEMA } },
      }),
    }, "Claude");
    if (result.stop_reason === "max_tokens") throw new Error("Claude ran out of room describing this photo. Try one with fewer items.");
    if (result.stop_reason === "refusal") throw new Error("Claude declined to describe this photo.");
    return parseItems(result.content?.filter((block) => block.type === "text").at(-1)?.text, "Claude");
  }
  if (config.openaiKey) {
    const result = await request("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.openaiVisionModel,
        input: [{ role: "user", content: [{ type: "input_text", text: VISION_PROMPT }, { type: "input_image", image_url: `data:image/jpeg;base64,${image}` }] }],
        text: { format: { type: "json_schema", name: "wardrobe_items", strict: true, schema: VISION_SCHEMA } },
      }),
    }, "OpenAI");
    const text = result.output_text || result.output?.flatMap((item) => item.content || []).find((item) => item.type === "output_text")?.text;
    return parseItems(text, "OpenAI");
  }
  throw new Error("No API key is configured for photo detection");
}

/** The only image generation in the app. Always the official endpoint, always with the user's own key. */
export async function editImage(config, { prompt, images, size }) {
  if (!config.openaiKey) throw new Error("Generated photos need OPENAI_API_KEY. Claude can't create images itself.");
  const form = new FormData();
  form.set("model", config.openaiImageModel);
  form.set("prompt", prompt);
  form.set("size", size);
  form.set("quality", config.openaiImageQuality);
  form.set("output_format", "png");
  for (const [index, image] of images.entries()) {
    const png = await sharp(image).rotate().toColorspace("srgb").png().toBuffer();
    form.append("image[]", new Blob([png], { type: "image/png" }), `image-${index + 1}.png`);
  }
  const result = await request("https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${config.openaiKey}` }, body: form }, "OpenAI");
  const encoded = result.data?.[0]?.b64_json;
  if (!encoded) throw new Error("OpenAI returned no image");
  return Buffer.from(encoded, "base64");
}
