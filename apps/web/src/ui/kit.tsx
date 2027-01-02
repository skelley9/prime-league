import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { nicknameOf } from "@prime/league";
import { PENNANTS, type ClubLogo } from "../game/model.js";
import { LogoMark } from "./Logo.js";
import { useBack } from "./back.js";

/** A modal sheet. `bare` keeps the title for screen readers only, for content with its own heading (the player card). */
export function Sheet(p: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; bare?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useBack(p.onClose);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") p.onClose(); };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); prev?.focus?.(); };
  }, []);
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <div className={`sheet${p.bare ? " bare" : ""}`} role="dialog" aria-modal="true" aria-label={p.title} tabIndex={-1} ref={ref} style={p.wide ? { width: "min(1000px,100%)" } : undefined}>
        <button className="btn icon x" onClick={p.onClose} aria-label="Close">✕</button>
        {p.bare ? <h2 className="sr-only">{p.title}</h2> : <h2 style={{ paddingRight: 52, marginBottom: 12 }}>{p.title}</h2>}
        {p.children}
      </div>
    </div>
  );
}

/** An in-page confirmation (the frame refuses window.confirm). */
export function Confirm(p: { title: string; body: ReactNode; yes: string; no?: string; danger?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <Sheet title={p.title} onClose={p.onNo}>
      <div className="stack">{p.body}</div>
      <div className="row" style={{ marginTop: 18 }}>
        <button className={`btn ${p.danger ? "warn" : "go"}`} onClick={p.onYes}>{p.yes}</button>
        <button className="btn" onClick={p.onNo}>{p.no ?? "Cancel"}</button>
      </div>
    </Sheet>
  );
}

const GRADE_TINT = ["--g20", "--g30", "--g40", "--g50", "--g60", "--g70", "--g80"];
export function gradeColor(g: number): string {
  const i = Math.max(0, Math.min(6, Math.round((g - 20) / 10)));
  return `var(${GRADE_TINT[i]})`;
}

/** A scout's word for a 20-80 fielding grade at a position (D-146). */
export function gloveWord(g: number | null | undefined): string {
  if (g === undefined || g === null) return "Not rated";
  return g >= 70 ? "Gold Glove" : g >= 60 ? "Plus" : g >= 55 ? "Above average" : g >= 45 ? "Average" : g >= 40 ? "Fringe" : g >= 30 ? "Poor" : "Liability";
}

export function Grade({ g, title }: { g?: number | null; title?: string }) {
  if (g === undefined || g === null) return <span className="grade" style={{ background: "var(--paper2)" }} title="Not recorded">–</span>;
  // Scouts write grades in fives (D-147): the 20-80 scale is a rough read, not the sim's exact number.
  const s5 = Math.round(g / 5) * 5;
  return <span className="grade" style={{ background: gradeColor(s5) }} title={title ?? `${s5} on the scout's 20-80 scale, in fives (50 is average, 60 plus, 70 plus-plus)`}>{s5}</span>;
}

/** A bar with a mark on it. Red past the mark, unless the mark is a minimum (`min`): then red short of it. */
export function Meter({ value, max, mark, label, min }: { value: number; max: number; mark?: number; label: string; min?: boolean }) {
  const pct = max > 0 ? Math.min(100, (100 * value) / max) : 0;
  return (
    <div className="meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}>
      <i className={mark !== undefined && (min ? value < mark : value > mark) ? "over" : ""} style={{ width: `${pct}%` }} />
      {mark !== undefined && max > 0 && <b style={{ left: `${Math.min(100, (100 * mark) / max)}%` }} />}
    </div>
  );
}

/** A club's name that breaks between the town and the nickname and nowhere else, so a narrow column holds it in two lines (D-207). */
export function ClubName({ name }: { name: string }) {
  const nick = nicknameOf(name), town = name.slice(0, name.length - nick.length).trim();
  return town && town.length <= 18 && name.endsWith(nick) ? <><span className="nw">{town}</span> <span className="nw">{nick}</span></> : <>{name}</>;
}

export function Pennant({ color, abbr, logo }: { color: number; abbr: string; logo?: ClubLogo }) {
  if (logo) return <LogoMark logo={logo} size={28} />;
  const [bg, fg] = PENNANTS[color % PENNANTS.length]!;
  // The wrapper carries the light edge a pennant needs on a dark board: the flag's own shape is cut out, and would cut an edge off too (D-204).
  return <span className="pen" aria-hidden="true"><span className="pennant" style={{ background: bg, color: fg }}>{abbr.slice(0, 3)}</span></span>;
}

export function Seg<T extends string | number>(p: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={p.label}>
      {p.options.map((o) => <button key={String(o.value)} aria-pressed={o.value === p.value} onClick={() => p.onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function Loading({ label, loaded, total }: { label: string; loaded?: number; total?: number }) {
  const pct = total ? Math.min(100, Math.round((100 * (loaded ?? 0)) / total)) : null;
  return (
    <div className="wrap section" style={{ maxWidth: 560 }}>
      <div className="board">
        <div className="px">{label}</div>
        {pct !== null && (
          <>
            <div className="vt" style={{ fontSize: 48 }}>{pct}%</div>
            <div className="meter" style={{ marginTop: 6 }}><i style={{ width: `${pct}%` }} /></div>
            <p className="muted small" style={{ marginTop: 8 }}>{total! > 1e5 && `${((loaded ?? 0) / 1048576).toFixed(1)} of ${(total! / 1048576).toFixed(1)} MB. `}The player file is cached after the first visit.</p>
          </>
        )}
        {pct === null && <div className="vt" style={{ fontSize: 36 }}>…</div>}
      </div>
    </div>
  );
}

export const money = (x: number) => `$${x.toFixed(x >= 10 ? 1 : 2)}M`;
export const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;

const scroller = (el: HTMLElement | null): HTMLElement => {
  for (let e = el?.parentElement; e; e = e.parentElement) {
    const o = getComputedStyle(e).overflowY;
    if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight) return e;
  }
  return (document.scrollingElement as HTMLElement) ?? document.documentElement;
};

/**
 * Keeps a control where the finger is while it changes things around it: text
 * above that grows a line, a drawing that redraws taller. Call `hold()` as the
 * value changes; after the render the nearest scroller moves by however far the
 * control moved, so the page never jumps under a drag (D-154).
 */
export function useSteady<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const top = useRef<number | null>(null);
  const fix = () => {
    const el = ref.current, t = top.current;
    if (!el || t == null) return;
    const d = el.getBoundingClientRect().top - t;
    if (Math.abs(d) >= 1) scroller(el).scrollBy({ top: d, behavior: "instant" as ScrollBehavior });
  };
  useLayoutEffect(() => {
    if (top.current == null) return;
    fix();
    // a part that redraws a frame later (a park drawing) gets one more look
    const id = requestAnimationFrame(() => { fix(); top.current = null; });
    return () => cancelAnimationFrame(id);
  });
  return { ref, hold: () => { if (ref.current) top.current = ref.current.getBoundingClientRect().top; } };
}

/** A labelled range slider with its value shown beside it. */
export function Slider(p: { label: string; value: number; min: number; max: number; step: number; unit?: string; help?: string; fmt?: (v: number) => string; onChange: (v: number) => void }) {
  const st = useSteady<HTMLInputElement>();
  return (
    <div className="sl">
      <span className="label">{p.label}</span>
      <input ref={st.ref} type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => { st.hold(); p.onChange(Number(e.target.value)); }} aria-label={p.label} />
      <output>{p.fmt ? p.fmt(p.value) : `${p.value.toLocaleString("en-US")}${p.unit ? ` ${p.unit}` : ""}`}</output>
      {p.help && <span className="help" style={{ gridColumn: "1/-1", marginTop: 0 }}>{p.help}</span>}
    </div>
  );
}

/**
 * Handedness, big enough to read at a glance (D-104). A hitter shows how he
 * bats, a pitcher how he throws; `both` shows bats and throws. L is ink on
 * amber, R plain paper, S (switch) field green.
 */
/** A hand badge. `est` ("b", "t" or "bt") marks hands never recorded and estimated from position and era (D-136): dashed, with "~". */
export function Hand({ bats, throws, role = "bat", both, est }: { bats?: string; throws?: string; role?: "bat" | "pit"; both?: boolean; est?: string }) {
  const one = (h: string | undefined, kind: "bat" | "pit") => {
    const x = h === "B" ? "S" : h && h !== "?" ? h : "?";
    const guess = !!est && est.includes(kind === "bat" ? "b" : "t") && x !== "?";
    const word = (kind === "bat" ? (x === "S" ? "Switch hitter" : x === "?" ? "Bats: not recorded" : `Bats ${x === "L" ? "left" : "right"}`) : x === "?" ? "Throws: not recorded" : `Throws ${x === "L" ? "left" : "right"}`) + (guess ? " (estimated: never recorded)" : "");
    return <span className={`hand h${x === "?" ? "Q" : x}${guess ? " est" : ""}`} title={word} aria-label={word}>{kind === "pit" && both ? <small>T</small> : kind === "bat" && both ? <small>B</small> : null}{guess ? "~" : ""}{x}</span>;
  };
  if (both) return <span className="hands">{one(bats, "bat")}{one(throws, "pit")}</span>;
  return role === "pit" ? one(throws, "pit") : one(bats, "bat");
}

/** A whole-number stepper with 44px buttons. */
export function Stepper(p: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; unit?: (n: number) => string }) {
  return (
    <div className="stepper" role="group" aria-label={p.label}>
      <span className="label">{p.label}</span>
      <button className="btn icon" aria-label={`Fewer: ${p.label}`} disabled={p.value <= p.min} onClick={() => p.onChange(p.value - 1)}>−</button>
      <output aria-live="polite">{p.value}<small>{p.unit ? ` ${p.unit(p.value)}` : ""}</small></output>
      <button className="btn icon" aria-label={`More: ${p.label}`} disabled={p.value >= p.max} onClick={() => p.onChange(p.value + 1)}>+</button>
    </div>
  );
}
