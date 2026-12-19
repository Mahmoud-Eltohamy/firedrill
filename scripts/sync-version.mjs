// Single source of truth for the Fire Drill version is the Firefox add-on
// manifest. Every other version literal is derived from it by this script.
//
//   node scripts/sync-version.mjs           # write the derived versions
//   node scripts/sync-version.mjs --check   # fail if any derived version drifts
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(root, "extensions/firefox/manifest.json");
const version = JSON.parse(readFileSync(manifestPath, "utf8")).version;

if (!version) {
  console.error("extensions/firefox/manifest.json has no version field.");
  process.exit(1);
}

const targets = [
  { path: "package.json", pattern: /("version":\s*")[^"]+(")/ },
  { path: "src/cli.ts", pattern: /(\.version\(")[^"]+("\))/ },
  { path: "scripts/mcp-gateway.mjs", pattern: /(version:\s*")[^"]+(")/ },
];

const check = process.argv.includes("--check");
let drift = false;

for (const target of targets) {
  const file = join(root, target.path);
  const before = readFileSync(file, "utf8");

  if (!target.pattern.test(before)) {
    console.error(`Could not find a version literal in ${target.path}.`);
    process.exit(1);
  }

  const after = before.replace(target.pattern, `$1${version}$2`);
  if (before === after) continue;

  if (check) {
    drift = true;
    console.error(`Drift: ${target.path} does not match the add-on version ${version}.`);
  } else {
    writeFileSync(file, after);
    console.log(`Synced ${target.path} -> ${version}`);
  }
}

if (check && drift) {
  console.error("Run `npm run version:sync` to align the derived versions.");
  process.exit(1);
}

console.log(`All versions match the add-on manifest (${version}).`);
