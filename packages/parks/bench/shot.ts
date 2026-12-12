/** Draw parks to an HTML page for a visual check: npx tsx packages/parks/bench/shot.ts out.html [ids...] */
import { writeFileSync } from "node:fs";
import { ARCHETYPES, fieldSvg } from "../src/index.js";
const [out, ...ids] = process.argv.slice(2);
const list = ids.length ? ARCHETYPES.filter((a) => ids.includes(a.id)) : ARCHETYPES.slice(0, 3);
let html = `<!doctype html><html><body style="margin:0;padding:8px;background:#F3EEE2;display:flex;flex-wrap:wrap;gap:8px">`;
for (const a of list) for (const t of ["day", "night"] as const) html += `<div>${fieldSvg(a.spec, { width: 440, time: t })}</div>`;
writeFileSync(out!, html + "</body></html>");
