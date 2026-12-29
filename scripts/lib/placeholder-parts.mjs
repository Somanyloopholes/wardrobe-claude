// Which parts of each drawing can have a color of their own. Plain data, shared with the gallery.
const TOP = ["sleeves", "collar", "yoke", "cuffs", "hem", "lining"];
const JACKET = ["sleeves", "collar", "yoke", "pockets", "cuffs", "hem", "lining"];

export const PLACEHOLDER_PARTS = {
  upperbody: {
    "t-shirt": TOP,
    "long-sleeve": TOP,
    henley: [...TOP, "placket", "buttons"],
    polo: [...TOP, "placket", "buttons"],
    shirt: [...TOP, "placket", "buttons", "pockets"],
    sweater: TOP,
    turtleneck: ["sleeves", "collar", "yoke", "cuffs", "hem"],
    hoodie: ["sleeves", "hood", "yoke", "drawstrings", "pockets", "cuffs", "hem", "lining"],
    tank: ["collar", "hem"],
  },
  wholebody_up: {
    jacket: [...JACKET, "zip"],
    "trucker-jacket": [...JACKET, "buttons"],
    "hooded-jacket": ["sleeves", "hood", "yoke", "pockets", "cuffs", "hem", "lining", "zip"],
    puffer: ["sleeves", "collar", "yoke", "zip"],
    blazer: ["sleeves", "collar", "pockets", "buttons", "lining"],
    coat: ["sleeves", "collar", "pockets", "cuffs", "buttons", "lining"],
  },
  wholebody: {
    dress: ["sleeves", "collar", "skirt", "waist", "lining"],
    jumpsuit: ["sleeves", "legs", "waist"],
  },
  lowerbody: {
    trousers: ["waistband", "pockets", "stripe", "buttons"],
    jeans: ["waistband", "pockets", "stitching", "buttons"],
    joggers: ["waistband", "stripe", "cuffs", "drawstrings"],
    shorts: ["waistband", "pockets", "hem", "buttons"],
    skirt: ["waistband", "hem"],
  },
  shoes: {
    sneaker: ["panels", "toe", "heel", "stripe", "tongue", "laces", "lining", "sole"],
    boot: ["toe", "heel", "laces", "lining", "sole"],
    chelsea: ["elastic", "tab", "toe", "sole"],
    "dress-shoe": ["toe", "heel", "laces", "sole"],
    sandal: ["sole"],
  },
  accessories_up: {
    cap: ["front", "brim", "button"],
    beanie: ["cuff", "pom"],
    belt: ["buckle", "stitching"],
    scarf: ["stripe", "fringe"],
    bag: ["handles", "base"],
    backpack: ["pockets", "handles", "zip"],
    tie: ["knot", "stripe"],
    watch: ["case", "face", "hands"],
    sunglasses: ["lenses"],
  },
};

/** The part that a piece's secondary color goes to when no part is named. */
export const ACCENT_PART = {
  "trucker-jacket": "collar", jeans: "stitching", sneaker: "sole", boot: "sole", chelsea: "sole", "dress-shoe": "sole", sandal: "sole",
  cap: "brim", beanie: "cuff", belt: "buckle", scarf: "stripe", bag: "handles", backpack: "pockets", tie: "stripe", watch: "case", sunglasses: "lenses",
};

export const PATTERNS = ["solid", "stripes", "check"];
export const canPattern = (part, style) => ["upperbody", "wholebody_up", "wholebody", "lowerbody"].includes(part) || ["beanie", "scarf", "bag"].includes(style);
