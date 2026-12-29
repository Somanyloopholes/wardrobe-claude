import sharp from "sharp";
import { ACCENT_PART, canPattern, PATTERNS, PLACEHOLDER_PARTS } from "./placeholder-parts.mjs";

// Simple drawings of common clothes. Every shape takes its color from the piece.
const HEX = /^#[0-9a-f]{6}$/i;
const rgb = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const hex = (values) => `#${values.map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("")}`;
const mix = (color, target, share) => hex(rgb(color).map((value, index) => value + (rgb(target)[index] - value) * share));
const brightness = (color) => { const [r, g, b] = rgb(color); return (r * 0.299 + g * 0.587 + b * 0.114) / 255; };
const isDark = (color) => brightness(color) < 0.28;
const lineFor = (color) => (isDark(color) ? mix(color, "#ffffff", 0.34) : mix(color, "#000000", 0.42));

const flip = (part) => `${part}<g transform="translate(1000 0) scale(-1 1)">${part}</g>`;
/** Seam: a line in the piece's own shade. */
const seam = (c, d, width = 6, extra = "") => `<path d="${d}" fill="none" stroke="${c.line}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
/** Filled part with an outline that suits its own color. */
const shape = (d, fill, width = 7) => `<path d="${d}" fill="${fill}" stroke="${lineFor(fill)}" stroke-width="${width}" stroke-linejoin="round"/>`;
/** Part that is only filled when it has a color of its own, and is a seam otherwise. */
const optional = (c, name, d, fallback = d) => (c.has(name) ? shape(d, c.of(name)) : seam(c, fallback));
const dots = (c, x, ys, r = 8) => ys.map((y) => { const fill = c.of("buttons", c.trim); return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${lineFor(fill)}" stroke-width="3"/>`; }).join("");

const TORSO = "M388 172Q500 236 612 172L702 206Q738 330 722 420L716 862Q500 886 284 862L278 420Q262 330 298 206Z";
const YOKE = "M388 172Q500 236 612 172L702 206Q727 290 727 376H273Q273 290 298 206Z";
const SHORT = "M300 205C236 228 196 310 148 436Q205 474 268 484L282 400Z";
const LONG = "M300 205C222 232 196 340 168 520L104 806Q150 834 204 830L276 560L284 400Z";
const CUFF = "M113 766Q160 792 216 786L204 830Q150 834 104 806Z";
const SHORT_CUFF = "M160 408Q214 444 274 454L268 484Q205 474 148 436Z";
const HEM = "M284 818Q500 842 716 818L716 862Q500 886 284 862Z";
const PANTS = "M326 112H674L694 250L744 898Q650 916 562 902L506 420H494L438 902Q350 916 256 898L306 250Z";

const neck = (c) => `<path d="M388 172Q500 142 612 172Q500 240 388 172Z" fill="${c.of("lining", c.inside)}"/>`;
const yoke = (c) => (c.has("yoke") ? shape(YOKE, c.of("yoke")) : "");
const crew = (c) => `<path d="M382 174Q500 256 618 174" fill="none" stroke="${c.of("collar", c.edge)}" stroke-width="24"/>${seam(c, "M376 182Q500 272 624 182")}`;
const points = (c) => flip(shape("M390 166L500 232L432 312L352 196Z", c.of("collar", c.edge)));
const placket = (c, end) => `${optional(c, "placket", `M476 226H524V${end}H476Z`)}${dots(c, 500, end > 600 ? [290, 400, 510, 620, 730, 830] : [262, 312, 362])}`;
const hem = (c) => optional(c, "hem", HEM, "M285 836Q500 860 715 836");
const cuffs = (c) => flip(optional(c, "cuffs", CUFF, "M112 770Q160 796 214 792"));
const shortCuffs = (c) => flip(optional(c, "cuffs", SHORT_CUFF, "M156 418Q212 454 272 464"));
const ribs = (c) => shape(HEM, c.of("hem", c.edge)) + flip(shape(CUFF, c.of("cuffs", c.edge)));
const zip = (c, from = 216) => { const teeth = c.of("zip", c.trim); return `<path d="M500 ${from}V872" stroke="${teeth}" stroke-width="10"/><path d="M500 ${from}V872" stroke="${lineFor(teeth)}" stroke-width="3" stroke-dasharray="5 7"/>`; };
const slits = (c) => flip(c.has("pockets") ? shape("M352 600L372 606L346 750L324 742Z", c.of("pockets")) : seam(c, "M352 600L324 742", 9));
const hood = (c, tall) => `${shape(tall ? "M350 216Q330 70 500 60Q670 70 650 216Q580 300 500 306Q420 300 350 216Z" : "M350 216Q340 90 500 80Q660 90 650 216Q590 290 500 300Q410 290 350 216Z", c.of("hood", c.edge))}<path d="M406 196Q404 118 500 112Q596 118 594 196Q500 276 406 196Z" fill="${c.of("lining", c.inside)}"/>`;
const strings = (c, d) => `<path d="${d}" fill="none" stroke="${c.of("drawstrings", c.trim)}" stroke-width="9" stroke-linecap="round"/>`;
const waistband = (c, d) => shape(d, c.of("waistband", c.edge));
const sideStripe = (c, d) => (c.has("stripe") ? flip(shape(d, c.of("stripe"), 3)) : "");

const top = (sleeve, detail) => ({ shapes: [{ d: sleeve, mirror: true, name: "sleeves" }, { d: TORSO }], detail: (c) => `${neck(c)}${yoke(c)}${detail(c)}` });

/** Shoes are drawn once from the side and placed twice. */
const pair = (one) => ({ draw: (c) => `<g transform="translate(150 60) scale(.8)">${one(c)}</g><g transform="translate(20 210) scale(.86)">${one(c)}</g>` });
const laces = (c, d) => { const color = c.of("laces", c.trim); return `<path d="${d}" fill="none" stroke="${lineFor(color)}" stroke-width="19" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round"/>`; };
const sole = (c, d) => shape(d, c.of("sole", c.sole));

const sneaker = (c) => [
  shape("M352 396Q372 336 430 330L462 420L420 470Z", c.of("tongue", c.edge)),
  shape("M196 560Q190 430 236 400Q300 440 372 396Q440 480 560 520Q700 545 770 600Q800 640 792 680H190Z", c.main),
  `<path d="M236 402Q300 442 370 400Q352 452 300 458Q250 452 236 402Z" fill="${c.of("lining", c.inside)}"/>`,
  c.has("panels") ? shape("M250 540Q340 560 420 500L520 548Q470 610 490 672H262Q240 600 250 540Z", c.of("panels")) + shape("M536 556Q610 560 660 590Q640 630 646 672H520Q506 610 536 556Z", c.of("panels")) : seam(c, "M250 540Q340 560 420 500"),
  optional(c, "heel", "M196 560Q192 470 214 424Q250 470 252 540L262 676H190Z", "M216 430Q256 520 240 600"),
  optional(c, "toe", "M640 552Q730 566 770 600Q800 640 792 680H664Q636 620 640 552Z", "M640 552Q620 610 644 672"),
  c.has("stripe") ? shape("M352 660L396 540L428 546L384 664Z", c.of("stripe"), 4) + shape("M420 664L460 556L492 562L452 666Z", c.of("stripe"), 4) : seam(c, "M372 660L414 546M438 664L476 560", 9),
  laces(c, "M392 416L340 440M420 452L368 478M456 484L404 512M498 508L448 536"),
  sole(c, "M180 672H802Q822 700 800 736Q500 756 196 738Q168 720 180 672Z"),
].join("");
const boot = (c) => [
  shape("M230 200H470Q466 380 520 460Q700 500 770 580Q806 640 796 686H214Q240 440 230 200Z", c.main),
  c.has("lining") ? shape("M230 200H470L469 240H231Z", c.of("lining")) : seam(c, "M232 236H468"),
  optional(c, "heel", "M222 470Q300 480 330 560L334 686H214Q222 580 222 470Z", "M222 500Q310 510 330 686"),
  optional(c, "toe", "M600 486Q720 520 770 580Q806 640 796 686H606Q580 590 600 486Z", "M600 486Q576 590 604 684"),
  laces(c, "M462 262L376 274M466 324L380 336M476 390L392 404M498 446L420 468"),
  sole(c, "M200 680H806Q824 712 804 746H456L440 734L420 756H204Q190 720 200 680Z"),
].join("");
const chelsea = (c) => [
  `<path d="M236 230Q190 180 214 158Q250 154 254 226" fill="none" stroke="${lineFor(c.of("tab", c.main))}" stroke-width="19"/><path d="M236 230Q190 180 214 158Q250 154 254 226" fill="none" stroke="${c.of("tab", c.main)}" stroke-width="10"/>`,
  shape("M230 220H474Q470 390 530 462Q700 500 770 580Q806 640 796 686H214Q240 440 230 220Z", c.main),
  c.has("toe") ? shape("M610 484Q720 520 770 580Q806 640 796 686H620Q590 590 610 484Z", c.of("toe")) : "",
  shape("M318 220H400L392 480Q356 510 330 480Z", c.of("elastic", c.inside)),
  sole(c, "M200 680H806Q822 706 804 736H440L424 756H204Q190 716 200 680Z"),
].join("");
const dressShoe = (c) => [
  shape("M200 560Q196 470 230 440Q330 500 430 462Q520 530 660 556Q790 590 812 650L806 690H196Z", c.main),
  optional(c, "heel", "M200 560Q196 470 230 440Q290 474 340 480Q360 590 330 690H196Z", "M396 474Q380 600 330 684"),
  optional(c, "toe", "M640 552Q790 586 812 650L806 690H628Q610 620 640 552Z", "M640 556Q610 620 628 684"),
  laces(c, "M446 484L400 514M486 514L440 544"),
  sole(c, "M188 684H814Q826 700 812 716H420V744H196Q184 712 188 684Z"),
].join("");
const sandal = (c) => shape("M330 660Q420 470 560 540L640 660H560Q520 590 450 660Z", c.main) + shape("M200 640Q210 500 300 520L330 560Q250 560 244 650Z", c.main) + sole(c, "M176 652H820Q834 690 806 724Q480 744 190 724Q164 700 176 652Z");

const DRAWINGS = {
  "t-shirt": top(SHORT, (c) => crew(c) + hem(c) + shortCuffs(c)),
  "long-sleeve": top(LONG, (c) => crew(c) + hem(c) + cuffs(c)),
  henley: top(LONG, (c) => crew(c) + placket(c, 400) + hem(c) + cuffs(c)),
  polo: top(SHORT, (c) => placket(c, 400) + points(c) + hem(c) + shortCuffs(c)),
  shirt: top(LONG, (c) => placket(c, 870) + points(c) + optional(c, "pockets", "M566 372H664V470L615 494L566 470Z") + (c.has("hem") ? hem(c) : "") + cuffs(c)),
  sweater: top(LONG, (c) => crew(c) + ribs(c)),
  turtleneck: top(LONG, (c) => shape("M394 96Q500 74 606 96L620 190Q500 250 380 190Z", c.of("collar", c.edge)) + seam(c, "M388 142Q500 120 612 142") + ribs(c)),
  hoodie: top(LONG, (c) => hood(c, true) + strings(c, "M462 272V400M538 272V400") + optional(c, "pockets", "M372 640H628L672 780H328Z") + ribs(c)),
  tank: {
    shapes: [{ d: "M372 130Q392 300 500 316Q608 300 628 130L694 138Q686 330 730 410L722 866Q500 888 278 866L270 410Q314 330 306 138Z" }],
    detail: (c) => (c.has("collar") ? `<path d="M380 132Q400 290 500 304Q600 290 620 132" fill="none" stroke="${c.of("collar")}" stroke-width="20"/>` : "") + optional(c, "hem", "M280 826Q500 850 720 826L722 866Q500 888 278 866Z", "M279 838Q500 862 721 838"),
  },
  jacket: top(LONG, (c) => zip(c) + points(c) + slits(c) + ribs(c)),
  "trucker-jacket": top(LONG, (c) => seam(c, "M500 230V872") + flip(seam(c, "M280 420H500") + optional(c, "pockets", "M330 420V600H460V420Z") + optional(c, "pockets", "M330 420V452L395 486L460 452V420Z")) + dots(c, 500, [340, 420, 510, 610, 720, 820], 10) + dots(c, 395, [464]) + dots(c, 605, [464]) + slits(c) + (c.has("hem") ? hem(c) : "") + flip(shape("M390 160L500 236L424 336L336 200Z", c.of("collar", c.edge))) + cuffs(c)),
  "hooded-jacket": top(LONG, (c) => hood(c) + zip(c, 280) + slits(c) + cuffs(c) + hem(c)),
  puffer: top(LONG, (c) => [330, 440, 550, 660, 770].map((y) => seam(c, `M281 ${y}Q390 ${y + 22} 500 ${y}Q610 ${y + 22} 719 ${y}`, 9)).join("") + flip(seam(c, "M206 330Q240 366 284 372M186 450Q226 490 280 492M160 580Q206 616 262 612M132 700Q180 732 234 722", 9)) + zip(c) + shape("M384 120Q500 98 616 120L626 200Q500 262 374 200Z", c.of("collar", c.edge))),
  blazer: top(LONG, (c) => `<path d="M400 168L500 520L600 168Q500 232 400 168Z" fill="${c.of("lining", c.inside)}"/>${seam(c, "M500 520V872")}${flip(shape("M396 164L500 520L388 400L410 350L340 330L352 186Z", c.of("collar", c.edge)) + optional(c, "pockets", "M330 640H440V672H330Z"))}${dots(c, 516, [560, 660], 11)}`),
  coat: {
    shapes: [{ d: LONG, mirror: true, name: "sleeves" }, { d: "M388 172Q500 236 612 172L702 206Q738 330 722 420L744 944Q500 968 256 944L278 420Q262 330 298 206Z" }],
    detail: (c) => neck(c) + seam(c, "M500 430V956") + slits(c) + flip(shape("M390 162L500 430L380 380L402 326L330 306L346 190Z", c.of("collar", c.edge))) + dots(c, 526, [480, 600, 720], 12) + cuffs(c),
  },
  dress: {
    shapes: [{ d: SHORT, mirror: true, name: "sleeves" }, { d: "M388 172Q500 236 612 172L702 206Q738 330 672 470H328Q262 330 298 206Z" }, { d: "M328 462Q500 492 672 462Q700 720 796 930Q500 976 204 930Q300 720 328 462Z", name: "skirt" }],
    detail: (c) => neck(c) + crew(c) + seam(c, "M420 500L372 930M580 500L628 930M500 504V946") + optional(c, "waist", "M328 446Q500 476 672 446L676 490Q500 520 324 490Z", "M328 470Q500 500 672 470"),
  },
  jumpsuit: {
    shapes: [{ d: SHORT, mirror: true, name: "sleeves" }, { d: "M320 440H680L716 944Q640 956 562 944L508 600H492L438 944Q360 956 284 944Z", name: "legs" }, { d: "M388 150Q500 210 612 150L702 184Q730 290 680 450H320Q270 290 298 184Z" }],
    detail: (c) => optional(c, "waist", "M318 430H682L684 478H316Z", "M320 450H680") + seam(c, "M500 190V430", 9),
  },
  trousers: {
    shapes: [{ d: PANTS }],
    detail: (c) => sideStripe(c, "M306 250L330 170L346 176L330 260L282 900L256 898Z") + waistband(c, "M326 112H674L681 166H319Z") + seam(c, "M500 166V350Q470 340 466 300V166") + flip(optional(c, "pockets", "M330 170H372L322 316L304 310Z", "M330 186L306 300")) + dots(c, 500, [139], 9),
  },
  jeans: {
    shapes: [{ d: PANTS }],
    detail: (c) => { const s = { ...c, line: c.of("stitching", isDark(c.main) ? "#8d8577" : "#c98f4a") }; return waistband(c, "M326 112H674L681 166H319Z") + flip(c.has("pockets") ? shape("M318 170H420V262Q330 270 318 186Z", c.of("pockets")) : "") + seam(s, "M500 166V350Q470 340 466 300V166") + flip(seam(s, "M318 186Q330 270 420 262V170M306 250Q300 600 268 890M260 872Q350 890 440 878")) + dots(c, 500, [139], 9); },
  },
  joggers: {
    shapes: [{ d: "M326 112H674L700 270Q750 560 684 850H572L506 420H494L428 850H316Q250 560 300 270Z" }],
    detail: (c) => sideStripe(c, "M300 270L320 170L340 176L322 274Q276 560 340 850H316Q250 560 300 270Z") + waistband(c, "M326 112H674L682 170H318Z") + strings(c, "M484 150V270M516 150V250") + flip(shape("M316 846H430L424 912H326Z", c.of("cuffs", c.edge)) + (c.has("stripe") ? "" : seam(c, "M322 190L298 330"))),
  },
  shorts: {
    shapes: [{ d: "M316 250H684L714 400L748 700Q640 724 530 706L506 520H494L470 706Q360 724 252 700L286 400Z" }],
    detail: (c) => waistband(c, "M316 250H684L694 308H306Z") + seam(c, "M500 308V460Q474 450 470 420V308") + flip(optional(c, "pockets", "M314 312H362L306 446L284 438Z", "M316 324L290 430") + optional(c, "hem", "M256 662Q360 686 475 668L470 706Q360 724 252 700Z", "M255 672Q360 696 474 678")) + dots(c, 500, [279], 9),
  },
  skirt: {
    shapes: [{ d: "M356 230H644Q700 500 760 800Q500 850 240 800Q300 500 356 230Z" }],
    detail: (c) => seam(c, "M420 292L372 818M500 292V828M580 292L628 818") + (c.has("hem") ? shape("M248 762Q500 812 752 762L760 800Q500 850 240 800Z", c.of("hem")) : "") + waistband(c, "M356 230H644L656 290H344Z"),
  },
  sneaker: pair(sneaker),
  boot: pair(boot),
  chelsea: pair(chelsea),
  "dress-shoe": pair(dressShoe),
  sandal: pair(sandal),
  cap: {
    shapes: [{ d: "M250 560Q240 300 480 280Q720 290 730 560Q500 620 250 560Z" }],
    detail: (c) => (c.has("front") ? shape("M480 282Q720 290 730 560Q670 580 600 588Q590 400 480 282Z", c.of("front")) : "") + seam(c, "M480 282Q400 420 410 590M480 282Q590 400 600 590") + shape("M730 548Q900 560 930 640Q820 680 640 640Q440 600 262 574L250 552Q500 610 730 548Z", c.of("brim", c.edge)) + `<circle cx="480" cy="280" r="15" fill="${c.of("button", c.edge)}" stroke="${c.line}" stroke-width="6"/>`,
  },
  beanie: {
    shapes: [{ d: "M240 640Q220 250 500 240Q780 250 760 640Z" }],
    detail: (c) => seam(c, "M500 242V600M400 262Q350 430 356 600M600 262Q650 430 644 600") + (c.has("pom") ? `<circle cx="500" cy="200" r="74" fill="${c.of("pom")}" stroke="${lineFor(c.of("pom"))}" stroke-width="8" stroke-dasharray="14 9"/>` : "") + shape("M214 600Q500 560 786 600V760Q500 720 214 760Z", c.of("cuff", c.edge)) + `<path d="M290 594V750M370 586V742M450 582V738M550 582V738M630 586V742M710 594V750" stroke="${lineFor(c.of("cuff", c.edge))}" stroke-width="6"/>`,
  },
  belt: { draw: (c) => { const ring = 'cx="500" cy="500" rx="350" ry="230" fill="none"'; const metal = c.of("buckle", "#a9a59b"); return `<ellipse ${ring} stroke="${c.line}" stroke-width="92"/><ellipse ${ring} stroke="${c.main}" stroke-width="82"/>${[-30, 30].map((offset) => `<ellipse cx="500" cy="500" rx="${350 + offset}" ry="${230 + offset}" fill="none" stroke="${c.of("stitching", c.edge)}" stroke-width="4" stroke-dasharray="14 12"/>`).join("")}<path d="M416 660H584V800H416Z" fill="none" stroke="${lineFor(metal)}" stroke-width="34"/><path d="M416 660H584V800H416Z" fill="none" stroke="${metal}" stroke-width="24"/><path d="M500 730H590" stroke="${metal}" stroke-width="18"/>${[[660, 712], [720, 690]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8" fill="${c.inside}"/>`).join("")}`; } },
  scarf: {
    shapes: [{ d: "M300 180Q500 120 700 180Q740 300 640 360L668 900H520L500 420L300 340Q250 260 300 180Z" }],
    detail: (c) => (c.has("stripe") ? shape("M517 780L662 780L664 830H518Z", c.of("stripe"), 3) + shape("M514 690L657 690L659 740H516Z", c.of("stripe"), 3) : "") + seam(c, "M330 210Q500 300 690 240M340 320Q480 380 640 356") + `<path d="M540 904V956M580 904V956M620 904V956M654 904V956" stroke="${c.of("fringe", c.main)}" stroke-width="13" stroke-linecap="round"/>`,
  },
  bag: {
    before: (c) => `<path d="M350 392Q350 160 500 160Q650 160 650 392" fill="none" stroke="${lineFor(c.of("handles", c.edge))}" stroke-width="36"/><path d="M350 392Q350 160 500 160Q650 160 650 392" fill="none" stroke="${c.of("handles", c.edge)}" stroke-width="24"/>`,
    shapes: [{ d: "M210 380H790L830 880H170Z" }],
    detail: (c) => (c.has("base") ? shape("M182 730H818L830 880H170Z", c.of("base")) : "") + seam(c, "M206 430H794"),
  },
  backpack: {
    before: (c) => `<path d="M430 160Q440 80 500 80Q560 80 570 160" fill="none" stroke="${c.of("handles", c.line)}" stroke-width="22"/>`,
    shapes: [{ d: "M260 300Q270 140 500 140Q730 140 740 300L770 860Q500 900 230 860Z" }],
    detail: (c) => shape("M300 540H700L716 800Q500 830 284 800Z", c.of("pockets", c.edge)) + `<path d="M262 400Q500 430 738 400M304 600H696" fill="none" stroke="${c.of("zip", c.line)}" stroke-width="9" stroke-linecap="round"/>`,
  },
  tie: {
    shapes: [{ d: "M460 252H540L600 760L500 900L400 760Z" }],
    detail: (c) => (c.has("stripe") ? [340, 470, 600].map((y) => shape(`M${470 - (y - 252) / 9} ${y + 60}L${530 + (y - 252) / 9} ${y}V${y + 40}L${468 - (y - 252) / 9} ${y + 100}Z`, c.of("stripe"), 2)).join("") : "") + shape("M440 120H560L590 210L540 260H460L410 210Z", c.of("knot", c.edge)),
  },
  watch: {
    shapes: [{ d: "M420 90H580L600 330H400Z" }, { d: "M400 670H600L580 910H420Z" }],
    detail: (c) => { const rim = c.of("case", "#a9a59b"); const face = c.of("face", "#f3f1ec"); return `<circle cx="500" cy="500" r="190" fill="${rim}" stroke="${lineFor(rim)}" stroke-width="7"/><circle cx="500" cy="500" r="150" fill="${face}" stroke="${lineFor(rim)}" stroke-width="5"/><path d="M500 500V390M500 500L580 540" stroke="${c.of("hands", isDark(face) ? "#f3f1ec" : "#2b2a28")}" stroke-width="13" stroke-linecap="round"/>`; },
  },
  sunglasses: { draw: (c) => `<path d="M440 470Q500 430 560 470" fill="none" stroke="${c.main}" stroke-width="26"/>${flip(`<path d="M130 420H450Q470 640 300 650Q150 640 130 420Z" fill="${c.of("lenses", "#4a4744")}" stroke="${c.main}" stroke-width="28"/>`)}` },
};

/** Check how a placeholder should be drawn, and return only what is needed to draw it again. */
export function placeholderRecipe(part, { style, pattern = "solid", colors = {} }) {
  const styles = PLACEHOLDER_PARTS[part];
  if (!styles) throw new Error(`No placeholders for ${part}`);
  if (!Object.hasOwn(styles, style ?? "")) throw new Error(`style must be one of ${Object.keys(styles).join(", ")}`);
  if (!PATTERNS.includes(pattern)) throw new Error(`pattern must be one of ${PATTERNS.join(", ")}`);
  if (pattern !== "solid" && !canPattern(part, style)) throw new Error(`${style} only comes in solid`);
  if (!colors || typeof colors !== "object" || Array.isArray(colors)) throw new Error("colors must be an object of part names and hex colors");
  const checked = {};
  for (const [name, color] of Object.entries(colors)) {
    if (!styles[style].includes(name)) throw new Error(`${style} has no part called ${name}. Its parts are ${styles[style].join(", ")}`);
    if (color === null || color === "") continue;
    if (typeof color !== "string" || !HEX.test(color)) throw new Error(`${name}: color must look like #1a2b3c`);
    checked[name] = color.toLowerCase();
  }
  return { style, pattern, colors: checked };
}

/** Transparent drawing of a piece. Parts without a color follow the main one. */
export async function drawPlaceholder({ part, color, secondaryColor = null, ...options }, size = 1024) {
  const { style, pattern, colors } = placeholderRecipe(part, options);
  const patterned = pattern !== "solid";
  const parts = { ...colors };
  const accent = ACCENT_PART[style];
  if (secondaryColor && !patterned && accent && !parts[accent]) parts[accent] = secondaryColor;
  const dark = isDark(color);
  const c = {
    main: color,
    line: lineFor(color),
    edge: dark ? mix(color, "#ffffff", 0.09) : mix(color, "#000000", 0.08),
    inside: mix(color, "#000000", dark ? 0.45 : 0.32),
    trim: dark ? mix(color, "#ffffff", 0.6) : mix(color, "#ffffff", 0.55),
    sole: brightness(color) > 0.75 ? "#d3cdc2" : "#ece7dc",
    has: (name) => Boolean(parts[name]),
    of: (name, fallback) => parts[name] || fallback,
  };
  const drawing = DRAWINGS[style];
  let body = drawing.draw ? drawing.draw(c) : drawing.before?.(c) || "";
  for (const { d, mirror, name } of drawing.shapes || []) {
    const fill = c.of(name, color);
    // A part with its own color is plain, so a striped tee can have solid sleeves.
    const cover = patterned && !c.has(name) ? `<path d="${d}" fill="url(#pattern)"/>` : "";
    const piece = `<path d="${d}" fill="${fill}"/>${cover}<path d="${d}" fill="url(#light)"/><path d="${d}" fill="none" stroke="${lineFor(fill)}" stroke-width="7" stroke-linejoin="round"/>`;
    body += mirror ? flip(piece) : piece;
  }
  if (drawing.detail) body += drawing.detail(c);
  const second = secondaryColor || mix(color, dark ? "#ffffff" : "#000000", 0.45);
  const defs = `<linearGradient id="light" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".13"/><stop offset=".3" stop-color="#fff" stop-opacity=".07"/><stop offset=".7" stop-color="#fff" stop-opacity=".03"/><stop offset="1" stop-color="#000" stop-opacity=".15"/></linearGradient>${patterned ? `<pattern id="pattern" width="64" height="64" patternUnits="userSpaceOnUse">${pattern === "stripes" ? `<path d="M0 0H64V26H0Z" fill="${second}"/>` : `<path d="M0 0H64V18H0Z" fill="${second}" opacity=".6"/><path d="M0 0H18V64H0Z" fill="${second}" opacity=".6"/>`}</pattern>` : ""}`;
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1000 1000"><defs>${defs}</defs>${body}</svg>`)).png().toBuffer();
}
