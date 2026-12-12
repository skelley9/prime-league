/**
 * Build the park builder page: the real @prime/parks model bundled in, plus the
 * real-park catalog from the current data build.
 *
 *   npx tsx design/park-builder/build.ts [out.html]
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadParkCatalog } from "../../packages/parks/src/node.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const out = resolve(process.argv[2] ?? join(here, "index.html"));
const bundle = execFileSync(join(root, "node_modules/.bin/esbuild"), [
  join(root, "packages/parks/src/index.ts"), "--bundle", "--format=iife", "--global-name=Parks", "--minify", "--target=es2020",
]).toString();
const r = (x: number) => Math.round(x * 1000) / 1000;
const catalog = loadParkCatalog().map((p) => [p.name, p.city ?? "", p.league, p.from, p.to, r(p.f.R), r(p.f.HR), r(p.f["2B"]), r(p.f["3B"]), r(p.f["1B"]), r(p.f.K), r(p.f.BB), p.key]);
if (!catalog.length) throw new Error("No data build found. Run: pnpm etl");
// Inside <script>, "</" must not appear in data.
const json = JSON.stringify(catalog).replace(/<\//g, "<\\/");
const page = readFileSync(join(here, "template.html"), "utf8")
  .replace("/*PARKS*/", () => bundle.replace(/<\/script/gi, "<\\/script"))
  .replace("/*CATALOG*/", () => json);
writeFileSync(out, page);
console.log(`${out}: ${(page.length / 1024).toFixed(0)} KB, ${catalog.length} real park-decades`);
