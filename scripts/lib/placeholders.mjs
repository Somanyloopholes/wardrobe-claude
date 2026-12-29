import sharp from "sharp";

// Simple drawings of common clothes, tinted to a piece's own colors.
const rgb = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const hex = (values) => `#${values.map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("")}`;
const mix = (color, target, share) => hex(rgb(color).map((value, index) => value + (rgb(target)[index] - value) * share));
const brightness = (color) => { const [r, g, b] = rgb(color); return (r * 0.299 + g * 0.587 + b * 0.114) / 255; };

const flip = (part) => `${part}<g transform="translate(1000 0) scale(-1 1)">${part}</g>`;
const dots = (x, ys, c, r = 8) => ys.map((y) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c.trim}" stroke="${c.line}" stroke-width="3"/>`).join("");

const TORSO = "M388 172Q500 236 612 172L702 206Q738 330 722 420L716 862Q500 886 284 862L278 420Q262 330 298 206Z";
const SHORT = "M300 205C236 228 196 310 148 436Q205 474 268 484L282 400Z";
const LONG = "M300 205C222 232 196 340 168 520L104 806Q150 834 204 830L276 560L284 400Z";
const back = (c) => `<path d="M388 172Q500 142 612 172Q500 240 388 172Z" fill="${c.inside}"/>`;
const crew = (c) => `<path d="M382 174Q500 256 618 174" fill="none" stroke="${c.edge}" stroke-width="22"/><path d="M376 182Q500 272 624 182" class="s"/>`;
const placket = (c, end) => `<path d="M476 226H524V${end}H476Z" class="s"/>${dots(500, end > 600 ? [290, 400, 510, 620, 730, 830] : [262, 312, 362].filter((y) => y < end), c)}`;
const collar = (c) => flip(`<path d="M390 166L500 232L432 312L352 196Z" fill="${c.edge}" class="o"/>`);
const hem = '<path d="M285 836Q500 860 715 836" class="s"/>';
const cuffs = flip('<path d="M112 770Q160 796 214 792" class="s"/>');
const ribs = (c) => `<path d="M284 818Q500 842 716 818L716 862Q500 886 284 862Z" fill="${c.edge}" class="o"/>${flip(`<path d="M113 766Q160 792 216 786L204 830Q150 834 104 806Z" fill="${c.edge}" class="o"/>`)}`;
const zip = (c, top = 216) => `<path d="M500 ${top}V872" stroke="${c.trim}" stroke-width="9"/><path d="M500 ${top}V872" stroke="${c.line}" stroke-width="3" stroke-dasharray="5 7"/>`;
const pockets = flip('<path d="M352 600L324 742" class="s" stroke-width="9"/>');

const top = (sleeve, detail) => ({ shapes: [...(sleeve ? [sleeve, "mirror"] : []), TORSO], detail: (c) => `${back(c)}${detail(c)}` });
const PANTS = "M326 112H674L694 250L744 898Q650 916 562 902L506 420H494L438 902Q350 916 256 898L306 250Z";
const waist = (c) => `<path d="M326 112H674L681 166H319Z" fill="${c.edge}" class="o"/><path d="M500 166V350Q470 340 466 300V166" class="s"/>${dots(500, [139], c, 9)}`;
const SHOE = {
  sneaker: { upper: "M196 560Q190 430 236 400Q300 440 372 396Q440 480 560 520Q700 545 770 600Q800 640 792 680H190Z", sole: "M180 672H802Q822 700 800 736Q500 756 196 738Q168 720 180 672Z", detail: () => '<path d="M384 414L330 442M416 452L360 482M456 484L398 516" class="s" stroke-width="13"/><path d="M590 528Q560 600 580 672M236 400Q250 540 200 600" class="s"/><path d="M330 640Q420 560 520 548" class="s" stroke-width="16"/>' },
  boot: { upper: "M230 200H470Q466 380 520 460Q700 500 770 580Q806 640 796 686H214Q240 440 230 200Z", sole: "M200 680H806Q824 712 804 746H456L440 734L420 756H204Q190 720 200 680Z", detail: () => '<path d="M470 250L380 262M474 320L384 332M484 390L396 404M514 452L430 476" class="s" stroke-width="12"/><path d="M230 236H470M580 484Q556 590 580 680" class="s"/>' },
  chelsea: { upper: "M230 220H474Q470 390 530 462Q700 500 770 580Q806 640 796 686H214Q240 440 230 220Z", sole: "M200 680H806Q822 706 804 736H440L424 756H204Q190 716 200 680Z", detail: (c) => `<path d="M318 220H400L392 480Q356 510 330 480Z" fill="${c.inside}" class="o"/><path d="M232 220Q196 180 214 160Q246 160 250 220" class="s" stroke-width="12"/>` },
  "dress-shoe": { upper: "M200 560Q196 470 230 440Q330 500 430 462Q520 530 660 556Q790 590 812 650L806 690H196Z", sole: "M188 684H814Q826 700 812 716H420V744H196Q184 712 188 684Z", detail: () => '<path d="M436 474L388 508M474 506L426 540M640 556Q610 620 628 684M396 474Q380 600 330 684" class="s" stroke-width="9"/>' },
  sandal: { upper: "M330 660Q420 470 560 540L640 660H560Q520 590 450 660ZM200 640Q210 500 300 520L330 560Q250 560 244 650Z", sole: "M176 652H820Q834 690 806 724Q480 744 190 724Q164 700 176 652Z", detail: () => "" },
};
const shoes = (kind) => {
  const { upper, sole, detail } = SHOE[kind];
  const one = (c) => `<path d="${upper}" fill="${c.main}" class="o"/>${detail(c)}<path d="${sole}" fill="${c.accent || c.sole}" class="o"/>`;
  return { draw: (c) => `<g transform="translate(150 60) scale(.8)">${one(c)}</g><g transform="translate(20 210) scale(.86)">${one(c)}</g>` };
};

export const STYLES = {
  upperbody: {
    "t-shirt": top(SHORT, (c) => crew(c) + hem + flip('<path d="M156 418Q212 454 272 464" class="s"/>')),
    "long-sleeve": top(LONG, (c) => crew(c) + hem + cuffs),
    henley: top(LONG, (c) => crew(c) + placket(c, 400) + hem + cuffs),
    polo: top(SHORT, (c) => placket(c, 400) + collar(c) + hem),
    shirt: top(LONG, (c) => placket(c, 870) + collar(c) + '<path d="M566 372H664V470L615 494L566 470Z" class="s"/>' + cuffs),
    sweater: top(LONG, (c) => crew(c) + ribs(c)),
    turtleneck: top(LONG, (c) => `<path d="M394 96Q500 74 606 96L620 190Q500 250 380 190Z" fill="${c.edge}" class="o"/><path d="M388 142Q500 120 612 142" class="s"/>${ribs(c)}`),
    hoodie: top(LONG, (c) => `<path d="M350 216Q330 70 500 60Q670 70 650 216Q580 300 500 306Q420 300 350 216Z" fill="${c.edge}" class="o"/><path d="M404 200Q400 112 500 106Q600 112 596 200Q500 286 404 200Z" fill="${c.inside}"/><path d="M462 268V400M538 268V400" stroke="${c.trim}" stroke-width="9"/><path d="M372 640H628L672 780H328Z" class="s"/>${ribs(c)}`),
    tank: { shapes: ["M372 130Q392 300 500 316Q608 300 628 130L694 138Q686 330 730 410L722 866Q500 888 278 866L270 410Q314 330 306 138Z"], detail: () => '<path d="M392 132Q412 278 500 292Q588 278 608 132" class="s"/><path d="M279 838Q500 862 721 838" class="s"/>' },
  },
  wholebody_up: {
    jacket: top(LONG, (c) => zip(c) + collar(c) + pockets + ribs(c)),
    "trucker-jacket": top(LONG, (c) => `<path d="M500 230V872" class="s"/>${flip('<path d="M280 420H500M330 420V452L395 486L460 452V420M330 452V600H460V452" class="s"/>')}${dots(500, [300, 400, 500, 610, 720, 820], c, 10)}${dots(395, [466], c)}${dots(605, [466], c)}${pockets}${flip(`<path d="M390 160L500 236L424 336L336 200Z" fill="${c.accent || c.edge}" class="o"/>`)}${cuffs}`),
    "hooded-jacket": top(LONG, (c) => `<path d="M350 216Q340 90 500 80Q660 90 650 216Q590 290 500 300Q410 290 350 216Z" fill="${c.edge}" class="o"/><path d="M410 190Q412 128 500 122Q588 128 590 190Q500 262 410 190Z" fill="${c.inside}"/>${zip(c, 236)}${pockets}${cuffs}${hem}`),
    puffer: top(LONG, (c) => `${[330, 440, 550, 660, 770].map((y) => `<path d="M281 ${y}Q390 ${y + 22} 500 ${y}Q610 ${y + 22} 719 ${y}" class="s" stroke-width="9"/>`).join("")}${flip('<path d="M206 330Q240 366 284 372M186 450Q226 490 280 492M160 580Q206 616 262 612M132 700Q180 732 234 722" class="s" stroke-width="9"/>')}${zip(c)}<path d="M384 120Q500 98 616 120L626 200Q500 262 374 200Z" fill="${c.edge}" class="o"/>`),
    blazer: top(LONG, (c) => `<path d="M400 168L500 520L600 168Q500 232 400 168Z" fill="${c.inside}"/><path d="M500 520V872" class="s"/>${flip(`<path d="M396 164L500 520L388 400L410 350L340 330L352 186Z" fill="${c.edge}" class="o"/><path d="M330 640H440V672H330Z" class="s"/>`)}${dots(516, [560, 660], c, 11)}`),
    coat: { shapes: [LONG, "mirror", "M388 172Q500 236 612 172L702 206Q738 330 722 420L744 944Q500 968 256 944L278 420Q262 330 298 206Z"], detail: (c) => `${back(c)}<path d="M500 430V956" class="s"/>${flip(`<path d="M390 162L500 430L380 380L402 326L330 306L346 190Z" fill="${c.edge}" class="o"/><path d="M340 610L316 740" class="s" stroke-width="9"/>`)}${dots(526, [480, 600, 720], c, 12)}${cuffs}` },
  },
  wholebody: {
    dress: { shapes: [SHORT, "mirror", "M388 172Q500 236 612 172L702 206Q738 330 672 470Q700 720 796 930Q500 976 204 930Q300 720 328 470Q262 330 298 206Z"], detail: (c) => `${back(c)}${crew(c)}<path d="M328 470Q500 500 672 470M420 500L372 930M580 500L628 930M500 504V946" class="s"/>` },
    jumpsuit: { shapes: [SHORT, "mirror", "M388 150Q500 210 612 150L702 184Q730 290 680 450L716 944Q640 956 562 944L508 600H492L438 944Q360 956 284 944L320 450Q270 290 298 184Z"], detail: () => '<path d="M320 450H680M500 190V600" class="s" stroke-width="9"/>' },
  },
  lowerbody: {
    trousers: { shapes: [PANTS], detail: (c) => `${waist(c)}${flip('<path d="M330 186L306 300" class="s"/><path d="M382 200L352 900" class="s" opacity=".5"/>')}` },
    jeans: { shapes: [PANTS], detail: (c) => `<g class="stitch">${waist(c)}${flip('<path d="M318 186Q330 270 420 262V170M306 250Q300 600 268 890M260 872Q350 890 440 878" class="s"/>')}</g>` },
    joggers: { shapes: ["M326 112H674L700 270Q750 560 684 850H572L506 420H494L428 850H316Q250 560 300 270Z"], detail: (c) => `<path d="M326 112H674L682 170H318Z" fill="${c.edge}" class="o"/><path d="M484 150V270M516 150V250" stroke="${c.trim}" stroke-width="8"/>${flip(`<path d="M316 846H430L424 912H326Z" fill="${c.edge}" class="o"/><path d="M322 190L298 330" class="s"/>`)}` },
    shorts: { shapes: ["M316 250H684L714 400L748 700Q640 724 530 706L506 520H494L470 706Q360 724 252 700L286 400Z"], detail: (c) => `<path d="M316 250H684L694 308H306Z" fill="${c.edge}" class="o"/><path d="M500 308V460Q474 450 470 420V308" class="s"/>${flip('<path d="M316 324L290 430M255 672Q360 696 474 678" class="s"/>')}${dots(500, [279], c, 9)}` },
    skirt: { shapes: ["M356 230H644Q700 500 760 800Q500 850 240 800Q300 500 356 230Z"], detail: (c) => `<path d="M356 230H644L656 290H344Z" fill="${c.edge}" class="o"/><path d="M420 292L372 818M500 292V828M580 292L628 818" class="s"/>` },
  },
  shoes: Object.fromEntries(Object.keys(SHOE).map((kind) => [kind, shoes(kind)])),
  accessories_up: {
    cap: { shapes: ["M250 560Q240 300 480 280Q720 290 730 560Q500 620 250 560Z"], detail: (c) => `<path d="M730 548Q900 560 930 640Q820 680 640 640Q440 600 262 574L250 552Q500 610 730 548Z" fill="${c.accent || c.edge}" class="o"/><path d="M480 282Q400 420 410 590M480 282Q590 400 600 590" class="s"/><circle cx="480" cy="280" r="15" fill="${c.edge}" class="o"/>` },
    beanie: { shapes: ["M240 640Q220 250 500 240Q780 250 760 640Z"], detail: (c) => `<path d="M500 242V600M400 262Q350 430 356 600M600 262Q650 430 644 600" class="s"/><path d="M214 600Q500 560 786 600V760Q500 720 214 760Z" fill="${c.accent || c.edge}" class="o"/><path d="M290 594V750M370 586V742M450 582V738M550 582V738M630 586V742M710 594V750" class="s"/>` },
    belt: { draw: (c) => `<ellipse cx="500" cy="500" rx="350" ry="230" fill="none" stroke="${c.line}" stroke-width="92"/><ellipse cx="500" cy="500" rx="350" ry="230" fill="none" stroke="${c.main}" stroke-width="82"/><ellipse cx="500" cy="500" rx="350" ry="230" fill="none" stroke="${c.edge}" stroke-width="4" stroke-dasharray="14 12"/><path d="M416 660H584V800H416Z" fill="none" stroke="${c.accent || "#a9a59b"}" stroke-width="26"/><path d="M500 730H590" stroke="${c.accent || "#a9a59b"}" stroke-width="18"/>${dots(660, [712], c, 7)}${dots(720, [690], c, 7)}` },
    scarf: { shapes: ["M300 180Q500 120 700 180Q740 300 640 360L668 900H520L500 420L300 340Q250 260 300 180Z"], detail: () => '<path d="M330 210Q500 300 690 240M340 320Q480 380 640 356M540 900V950M580 900V950M620 900V950M654 900V950" class="s"/>' },
    bag: { shapes: ["M210 380H790L830 880H170Z"], detail: (c) => `<path d="M350 380Q350 160 500 160Q650 160 650 380" fill="none" stroke="${c.line}" stroke-width="34"/><path d="M350 380Q350 160 500 160Q650 160 650 380" fill="none" stroke="${c.accent || c.edge}" stroke-width="26"/><path d="M206 430H794" class="s"/>` },
    backpack: { shapes: ["M260 300Q270 140 500 140Q730 140 740 300L770 860Q500 900 230 860Z"], detail: (c) => `<path d="M430 142Q440 80 500 80Q560 80 570 142" class="s" stroke-width="20"/><path d="M300 540H700L716 800Q500 830 284 800Z" fill="${c.accent || c.edge}" class="o"/><path d="M262 400Q500 430 738 400M304 600H696" class="s"/>` },
    tie: { shapes: ["M440 120H560L590 210L540 260L600 760L500 900L400 760L460 260L410 210Z"], detail: () => '<path d="M410 210L460 260H540L590 210" class="s"/>' },
    watch: { shapes: ["M420 90H580L600 330H400ZM400 670H600L580 910H420Z"], detail: (c) => `<circle cx="500" cy="500" r="190" fill="${c.accent || "#a9a59b"}" class="o"/><circle cx="500" cy="500" r="152" fill="#f3f1ec" class="o"/><path d="M500 500V390M500 500L580 540" stroke="#2b2a28" stroke-width="13" stroke-linecap="round"/>` },
    sunglasses: { draw: (c) => `<path d="M440 470Q500 430 560 470" fill="none" stroke="${c.main}" stroke-width="26"/>${flip(`<path d="M130 420H450Q470 640 300 650Q150 640 130 420Z" fill="${c.accent || "#4a4744"}" stroke="${c.main}" stroke-width="28"/>`)}` },
  },
};

export const PATTERNS = ["solid", "stripes", "check"];

/** Transparent 1024px drawing of a piece. */
export async function drawPlaceholder({ part, style, color, secondaryColor = null, pattern = "solid" }, size = 1024) {
  const styles = STYLES[part];
  if (!styles) throw new Error(`No placeholders for ${part}`);
  if (!Object.hasOwn(styles, style)) throw new Error(`style must be one of ${Object.keys(styles).join(", ")}`);
  if (!PATTERNS.includes(pattern)) throw new Error(`pattern must be one of ${PATTERNS.join(", ")}`);
  if (pattern !== "solid" && !styles[style].shapes) throw new Error(`${style} only comes in solid`);
  const dark = brightness(color) < 0.28;
  const patterned = pattern !== "solid";
  const c = {
    main: color,
    accent: patterned ? null : secondaryColor,
    line: dark ? mix(color, "#ffffff", 0.34) : mix(color, "#000000", 0.42),
    edge: dark ? mix(color, "#ffffff", 0.09) : mix(color, "#000000", 0.08),
    inside: mix(color, "#000000", dark ? 0.45 : 0.32),
    trim: dark ? mix(color, "#ffffff", 0.6) : mix(color, "#ffffff", 0.55),
    sole: brightness(color) > 0.75 ? "#d3cdc2" : "#ece7dc",
  };
  const { shapes, detail, draw } = styles[style];
  let body;
  if (draw) body = draw(c);
  else {
    const second = secondaryColor || mix(color, dark ? "#ffffff" : "#000000", 0.45);
    const layers = shapes.flatMap((shape, index) => (shape === "mirror" ? [] : [{ d: shape, mirror: shapes[index + 1] === "mirror" }]));
    body = layers.map(({ d, mirror }) => {
      const cover = patterned ? `<path d="${d}" fill="url(#pattern)"/>` : "";
      const piece = `<path d="${d}" fill="${color}"/>${cover}<path d="${d}" fill="url(#light)"/><path d="${d}" fill="none" class="o"/>`;
      return mirror ? flip(piece) : piece;
    }).join("") + detail(c);
    if (patterned) body = `<defs><pattern id="pattern" width="64" height="64" patternUnits="userSpaceOnUse">${pattern === "stripes" ? `<path d="M0 0H64V26H0Z" fill="${second}"/>` : `<path d="M0 0H64V18H0Z" fill="${second}" opacity=".6"/><path d="M0 0H18V64H0Z" fill="${second}" opacity=".6"/>`}</pattern></defs>${body}`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1000 1000"><defs><linearGradient id="light" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".13"/><stop offset=".3" stop-color="#fff" stop-opacity=".07"/><stop offset=".7" stop-color="#fff" stop-opacity=".03"/><stop offset="1" stop-color="#000" stop-opacity=".15"/></linearGradient><style>.o{stroke:${c.line};stroke-width:7;stroke-linejoin:round}.s{fill:none;stroke:${c.line};stroke-width:6;stroke-linecap:round;stroke-linejoin:round}.stitch .s{stroke:${secondaryColor || (dark ? "#8d8577" : "#c98f4a")}}</style></defs>${body}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
