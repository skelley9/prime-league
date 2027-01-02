/**
 * Whole numbers in columns, as small as they go (D-211).
 *
 * A column isn't stored as its numbers but as how far each one is from a
 * guess, because the guess is nearly always close: a man steals about as often
 * as he did last year, and his hits follow from his at-bats. What is left is
 * small numbers, written one byte plane after another, which gzip then packs.
 *
 * The writer (`pack.ts`, at build time only) tries the guesses and keeps the
 * best; the reader here makes the same guess from what it has read so far. All
 * of it is whole numbers and plain arithmetic, so every browser reads the same.
 */

/** Nothing recorded. */
export const NONE = -2147483648;

/** Which rows a column has a number for, and whether each is the same man's as the one before it. */
export interface Grid { size: number; rows: Int32Array; same: Uint8Array }

/** Whether a row is expected to have a number: most seasons counted double plays for everybody or for nobody. */
export type Kept = (i: number) => boolean;

/** One end of a file. The writer is handed the numbers and the reader hands them back, so one layout (`layout.ts`) serves both. */
export interface Columns {
  /** Numbers that go by a rate: his own so far, or everybody's, for each unit of one of the `by` columns (or of nothing at all). `kept`: where one is expected to be known. `into`: a column these rows are only a part of. */
  ints(g: Grid, from: Int32Array | undefined, by?: Int32Array[], kept?: Kept, into?: Int32Array): Int32Array;
  /** Numbers that follow from others by a rule, give or take. The rule may look at the rows before (`so`, the column so far). */
  near(g: Grid, from: Int32Array | undefined, guess: (i: number, so: Int32Array) => number, kept?: Kept): Int32Array;
  /** Labels: a place in some list, usually the one expected. */
  tags(g: Grid, from: Int32Array | undefined, expect: (i: number, so: Int32Array) => number): Int32Array;
  text(from: string[] | undefined): string[];
}

/** How a column is guessed: the column it goes by (0 is none), how much of a man's past counts (quarters a year; 255 is not at all), how hard the usual rate pulls, and that rate in 65,536ths. */
export interface Rule { by: number; keep: number; pull: number; rate: number }

/** With nothing to go by, every row counts the same. */
const UNIT = 16;

/** What a column has beyond its guesses, row by row: how far off each was, packed (`zig`), and which rows have a number at all (all of them, without `there`). */
export interface Over { z: Int32Array; there?: Uint8Array }

/**
 * Go down a column, row by row, each with its guess: the one walk both ends take.
 * Reading, what is left over (`z`) gives the numbers (`x`); writing, the other way.
 */
export function walk(g: Grid, by: Int32Array | undefined, rule: Rule, x: Int32Array, { z, there }: Over, reading: boolean): void {
  const { rows, same } = g, rate = rule.rate / 65536, pull = rule.pull, past = rule.keep !== 255, keep = past ? rule.keep / 4 : 0;
  let sum = 0, of = 0;
  for (let j = 0; j < rows.length; j++) {
    const i = rows[j]!, b = by === undefined ? UNIT : by[i]!, w = b === NONE ? 0 : b;
    if (same[j] === 0) sum = of = 0;
    if (there !== undefined && there[j] === 0) continue;
    const guess = Math.round((past && of + pull > 0 ? (sum + rate * pull) / (of + pull) : rate) * w);
    if (reading) x[i] = guess + unzig(z[j]!);
    else z[j] = zig(x[i]! - guess);
    if (past) { sum = sum * keep + x[i]!; of = of * keep + w; }
  }
}

/** Every row, all of the same kind. */
export function grid(size: number, same?: Uint8Array): Grid {
  const rows = new Int32Array(size);
  for (let i = 0; i < size; i++) rows[i] = i;
  return { size, rows, same: same ?? new Uint8Array(size) };
}
/** The rows that pass, and who is the same man (`man`) as the one before. */
export function some(size: number, man: Int32Array, pass: (i: number) => boolean): Grid {
  const rows = new Int32Array(size), same = new Uint8Array(size);
  let n = 0;
  for (let i = 0; i < size; i++) if (pass(i)) { same[n] = n > 0 && man[rows[n - 1]!] === man[i] ? 1 : 0; rows[n++] = i; }
  return { size, rows: rows.slice(0, n), same: same.slice(0, n) };
}

/** Reads a part back, column after column, in the order it was written. */
export class Reader implements Columns {
  private at = 0;
  private readonly view: DataView;
  constructor(private readonly b: Uint8Array) { this.view = new DataView(b.buffer, b.byteOffset, b.byteLength); }

  /** The next column's leftovers, kept smallest byte first. Rows that aren't as expected (`kept`) are marked. */
  private over({ rows }: Grid, kept?: Kept): Over {
    const b = this.b, n = rows.length, head = b[this.at++]!, width = head >> 1, odd = head & 1, mask = this.at, z = new Int32Array(n);
    let there: Uint8Array | undefined, have = n;
    if (odd) this.at += (n + 7) >> 3;
    if (odd || kept) {
      there = new Uint8Array(n); have = 0;
      for (let j = 0; j < n; j++) have += there[j] = (!kept || kept(rows[j]!) ? 1 : 0) ^ (odd ? (b[mask + (j >> 3)]! >> (j & 7)) & 1 : 0);
      if (have === n) there = undefined;
    }
    for (let k = 0; k < width; k++, this.at += have) {
      const p = this.at, by = 8 * k;
      if (there === undefined) for (let j = 0; j < n; j++) z[j]! |= b[p + j]! << by;
      else for (let j = 0, t = p; j < n; j++) if (there[j] === 1) z[j]! |= b[t++]! << by;
    }
    return { z, there };
  }

  ints(g: Grid, _from: Int32Array | undefined, by: Int32Array[] = [], kept?: Kept, into: Int32Array = blank(g)): Int32Array {
    const rule: Rule = { by: this.b[this.at]!, keep: this.b[this.at + 1]!, pull: this.view.getInt32(this.at + 2, true), rate: this.view.getInt32(this.at + 6, true) };
    this.at += 10;
    walk(g, rule.by ? by[rule.by - 1] : undefined, rule, into, this.over(g, kept), true);
    return into;
  }

  near(g: Grid, _from: Int32Array | undefined, guess: (i: number, so: Int32Array) => number, kept?: Kept): Int32Array {
    const { z, there } = this.over(g, kept), out = blank(g), { rows } = g;
    for (let j = 0; j < rows.length; j++) if (there === undefined || there[j] === 1) { const i = rows[j]!; out[i] = guess(i, out) + unzig(z[j]!); }
    return out;
  }

  tags(g: Grid, _from: Int32Array | undefined, expect: (i: number, so: Int32Array) => number): Int32Array {
    const { z } = this.over(g), out = blank(g), { rows } = g;
    // Every row is guessed, right or wrong: a guess may keep notes on the rows before it.
    for (let j = 0; j < rows.length; j++) { const i = rows[j]!, t = z[j]!, e = expect(i, out); out[i] = t ? t - 1 : e; }
    return out;
  }

  text(): string[] {
    const n = this.view.getUint32(this.at, true), size = this.view.getUint32(this.at + 4, true), from = (this.at += 8);
    this.at += size;
    return n ? new TextDecoder().decode(this.b.subarray(from, this.at)).split("\n") : [];
  }

  /** Nothing is left over: the file and the layout agree. */
  done(): boolean { return this.at === this.b.length; }
}

/** A column with nothing in it yet. */
export const blank = (g: Grid): Int32Array => new Int32Array(g.size).fill(NONE);

/** 0, -1, 1, -2, 2 as 0, 1, 2, 3, 4: a small number either way is a small byte. Whole numbers of 32 bits, and no dividing: it runs seventeen million times. */
export const zig = (x: number) => (x << 1) ^ (x >> 31);
const unzig = (z: number) => (z >>> 1) ^ -(z & 1);
