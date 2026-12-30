import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Root of the app, wherever it was cloned or installed as a plugin. */
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function parseEnv(file) {
  if (!existsSync(file)) return {};
  const values = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    const value = match[2].replace(/^(["'])(.*)\1$/, "$2");
    if (value) values[match[1]] = value;
  }
  return values;
}

function expandHome(value) {
  return value.replace(/^~(?=$|[\\/])/, os.homedir());
}

/**
 * Settings, strongest first: process environment, <data>/.env, <app>/.env.
 * Personal data lives outside the app folder so that plugin updates and
 * `git push` can never touch it.
 */
export function loadConfig() {
  const appEnv = parseEnv(path.join(APP_ROOT, ".env"));
  const dataDir = path.resolve(APP_ROOT, expandHome(process.env.WARDROBE_DATA_DIR || appEnv.WARDROBE_DATA_DIR || path.join(os.homedir(), "Wardrobe")));
  const dataEnv = parseEnv(path.join(dataDir, ".env"));
  const setting = (name, fallback = "") => process.env[name] || dataEnv[name] || appEnv[name] || fallback;
  return {
    setting,
    dataDir,
    envFile: path.join(dataDir, ".env"),
    libraryFile: path.join(dataDir, "library.json"),
    outfitsFile: path.join(dataDir, "outfits.json"),
    wearsFile: path.join(dataDir, "wear-log.json"),
    tripsFile: path.join(dataDir, "trips.json"),
    styleFile: path.join(dataDir, "style.json"),
    placeFile: path.join(dataDir, "place.json"),
    importedDir: path.join(dataDir, "imported"),
    outfitImageDir: path.join(dataDir, "outfit-images"),
    inboxDir: path.join(dataDir, "inbox"),
    jobsDir: path.join(dataDir, "jobs"),
    modelsDir: path.resolve(expandHome(setting("WARDROBE_MODELS_DIR", path.join(os.homedir(), ".cache", "wardrobe", "models")))),
    // Only a key the user put in their wardrobe folder. One set in the shell belongs to other tools.
    anthropicKey: dataEnv.ANTHROPIC_API_KEY || "",
    anthropicModel: setting("ANTHROPIC_VISION_MODEL", "claude-sonnet-5-6"),
  };
}
