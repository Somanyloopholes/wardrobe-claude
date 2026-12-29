// Prompts for making a photo by hand in a separate image tool. This app never generates images.
/** Photo of the wardrobe owner wearing one piece. Image 1: the person. Image 2: the garment. */
export function modeledPrompt(garment, note = "") {
  return `Create a professional horizontal 3:2 editorial fashion photograph of the person in Image 1 wearing the exact clothing item from Image 2 (${garment.name}).

Preserve the person's recognizable face, hair, age, build, skin texture and body proportions. Preserve the featured item precisely: color, material, fit, construction, pattern, graphics, logos, text, closure and distinctive details. Do not redesign, simplify or reinterpret it.

Complete the outfit with understated neutral everyday clothes that do not cover or compete with the item. Keep the whole item visible in a natural pose, with arms and accessories away from it. Use a tasteful, unnamed real-world setting with warm natural light, realistic shadows and restrained color. Leave space around the person for cropping.

Avoid hidden garment details, invented closures, fake text or logos, extra people, text overlays, watermarks and a synthetic look.${note ? `\n\nExtra direction: ${note}` : ""}`;
}

/** Photo of the owner wearing a full outfit. Image 1: the person. Then one image per garment, in order. */
export function outfitPrompt(outfit, garments, note = "") {
  const list = garments.map((garment, index) => `Image ${index + 2}: exact ${({ upperbody: "top", wholebody_up: "outer layer", wholebody: "dress or one-piece", lowerbody: "bottom", shoes: "shoes", accessories_up: "accessory" })[garment.part]}, ${garment.name}.`).join("\n");
  const outer = garments.some((garment) => garment.part === "wholebody_up");
  const shoes = garments.some((garment) => garment.part === "shoes");
  return `Create a professional square editorial fashion photograph of the person in Image 1 wearing all of the referenced garments and no others.

Image 1: the person to preserve.
${list}

Outfit: ${outfit.name}
Setting: ${outfit.setting || "a quiet, unnamed street with soft daylight"}

Preserve the person's recognizable face, hair, age, build, skin texture and body proportions. Preserve every garment precisely: color, material, fit, construction, pattern, graphics, logos, text and real closures. ${shoes ? "" : "Plain understated shoes are allowed because none were selected. "}Show the complete person from head to shoes, centered, front-facing and relaxed, with arms away from the torso. Use warm natural light and restrained color.${outer ? "\n\nLayer the outer garment naturally so the piece beneath stays identifiable. Open it only if the reference shows a real full front opening; otherwise keep it closed exactly as designed. Never invent a zipper, buttons or opening." : ""}

Avoid missing or redesigned garments, extra visible clothing, crossed arms, cropped feet, extra people, text overlays, watermarks and a synthetic look.${note ? `\n\nExtra direction: ${note}` : ""}`;
}
