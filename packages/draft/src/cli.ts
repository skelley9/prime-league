/**
 * Try the auto-fill from a terminal.
 *
 *   pnpm autofill -- --style power,lefty --wildness 0.4 --seed 7
 *   pnpm autofill -- --team "1986 red sox"            (fill from one club-season)
 *   pnpm autofill -- --style hometown --franch BOS --mode season
 *   pnpm autofill -- --search "86 sox"                (search only)
 *   pnpm autofill -- --styles                         (list styles)
 *   --depth 100   pool depth: careers of 100+ games at a 162-game pace (0 = everyone)
 *   --order modern|classic|speed|zipper
 */
import { autoFill, DEFAULT_RULES, type StylePick } from "./autofill.js";
import { assignPositions, battingOrder, type OrderStyle } from "./lineup.js";
import { loadPool, type PoolMode } from "./node.js";
import { STYLES } from "./styles.js";
import { summarize } from "./summary.js";

function args(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[a.slice(2)] = "true";
    else { out[a.slice(2)] = next; i++; }
  }
  return out;
}

const a = args(process.argv.slice(2));
if (a.styles) {
  for (const s of STYLES) console.log(`${s.id.padEnd(13)} ${s.name.padEnd(18)} ${s.tagline}`);
  process.exit(0);
}
const mode = (a.mode ?? "prime") as PoolMode;
const t0 = Date.now();
const loaded = loadPool(mode);
if (!loaded) {
  console.error("No data build found. Run: python3 -m etl.prime_etl.cli all");
  process.exit(1);
}
const depth = Number(a.depth ?? 100);
const { teams } = loaded;
const pool = depth > 0 ? loaded.pool.subset((c) => (c.careerG162 ?? 0) >= depth) : loaded.pool;
console.log(`${pool.cards.length.toLocaleString()} ${mode} cards (pool depth ${depth || "everyone"}) loaded in ${Date.now() - t0} ms`);

const money = (x: number) => `$${x.toFixed(1)}M`;
const pad = (s: string | number, n: number) => String(s).padEnd(n);

if (a.search) {
  const r = pool.search({ text: a.search }, "war", Number(a.limit ?? 15));
  console.log(`Searched: ${r.understood || "(everything)"}`);
  for (const c of r.cards) console.log(`  ${pad(c.year, 5)}${pad(c.name, 24)}${pad(c.pos, 4)}${pad(c.bats + "/" + c.throws, 5)}${c.war.toFixed(1).padStart(5)} W  ${money(c.salary)}`);
  process.exit(0);
}

const styles: StylePick[] = (a.style ?? "balanced").split(",").map((id) => ({ id: id.trim() }));
for (const s of styles) {
  if (s.id === "hometown" && a.franch) s.params = { franch: a.franch.toUpperCase() };
  if (s.id === "time" && a.decade) s.params = { decade: Number(a.decade) };
}
const t1 = Date.now();
const res = autoFill({
  pool, teams,
  rules: { ...DEFAULT_RULES, cap: Number(a.cap ?? DEFAULT_RULES.cap) },
  styles,
  wildness: a.wildness !== undefined ? Number(a.wildness) : undefined,
  seed: a.seed ?? String(Date.now()),
  filters: a.team ? { text: a.team } : undefined,
});
console.log(`Filled in ${Date.now() - t1} ms · seed ${res.seed} · ${res.styles.map((s) => s.style.name).join(" + ")}`);
for (const n of res.notes) console.log(`  · ${n}`);
console.log("");
for (const p of res.picks) {
  const c = p.card;
  console.log(`${pad(p.slot.label, 9)}${pad(c.year, 5)}${pad(c.name, 24)}${pad(c.bats + "/" + c.throws, 5)}${p.wins.toFixed(1).padStart(5)} W ${money(c.salary).padStart(7)}  ${p.why.join(" · ")}`);
}
for (const s of res.empty) console.log(`${pad(s.label, 9)}(empty)`);
console.log(`\nPayroll ${money(res.payroll)} of ${money(Number(a.cap ?? DEFAULT_RULES.cap))} · ${money(res.left)} left`);

const by = (g: string) => res.picks.filter((p) => p.slot.group === g).map((p) => p.card);
const lineup = by("lineup");
const sum = summarize({ lineup, bench: by("bench"), rotation: by("rotation"), bullpen: [...by("closer"), ...by("bullpen")] });
console.log(
  `Lean: ${(sum.lefty * 100).toFixed(0)}% lefty PA${sum.unknownHand ? ` (${sum.unknownHand} unknown)` : ""} · HR/600 ${sum.hr600.toFixed(1)} · OBP ${sum.obp.toFixed(3)} · ` +
  `Power ${sum.grades.power} Speed ${sum.grades.speed} Eye ${sum.grades.eye} · rotation K/9 ${sum.rotK9.toFixed(1)} · age ${sum.avgAge ?? "?"} · ` +
  `${Object.entries(sum.decades).sort().map(([d, n]) => `${d} ${n}`).join(", ")}${sum.negroLeagues ? ` · Negro Leagues ${sum.negroLeagues}` : ""}`,
);

if (lineup.length === 9) {
  const placed = assignPositions(lineup, { dh: true });
  const order = battingOrder({ hitters: placed.map((p) => p.card), style: (a.order ?? "modern") as OrderStyle, seed: res.seed });
  console.log("\nBatting order");
  for (const o of order) {
    const pl = placed.find((p) => p.card === o.card)!;
    console.log(`  ${o.spot}. ${pad(o.card.name, 24)}${pad(pl.pos, 4)}${pad(o.card.bats, 3)}${o.why}${pl.note ? ` · ${pl.note}` : ""}`);
  }
}
