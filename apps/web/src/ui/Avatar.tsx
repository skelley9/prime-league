/**
 * The little players on screen (D-180): the card portrait, with a backdrop
 * tinted like a card photo of its era, and the field sprite for the live game.
 * See game/avatar.ts (the look) and game/sprite.ts (the pixels).
 */
import { useContext, useMemo } from "react";
import type { Card } from "@prime/draft";
import { kitFromUniform, kitOf, lookOf, type Era, type Kit, type Look } from "../game/avatar.js";
import { fieldSprite, portrait, PORTRAIT, FIELD, type Pose, type Run } from "../game/sprite.js";
import { uniformOf } from "../game/identity.js";
import type { LeagueSave } from "../game/model.js";
import { Ctx } from "../App.js";

const BACK: Record<Era, [sky: string, wall: string, grass: string]> = {
  pioneer: ["#dccaa0", "#8f7448", "#a68a56"],
  deadball: ["#d8c8a2", "#7f6a44", "#9a8a58"],
  golden: ["#c4d2bf", "#3f5a3c", "#6d8f55"],
  postwar: ["#b9d0c6", "#2f5a3a", "#5f9150"],
  seventies: ["#8cc1d1", "#24553a", "#4f9a44"],
  eighties: ["#9cc3db", "#1f4e3a", "#3f8a3e"],
  nineties: ["#a9c8de", "#1d3f36", "#3d8040"],
  aughts: ["#a4c6e2", "#1c3b33", "#3b7d3f"],
  modern: ["#9fc4e6", "#1b3530", "#3a7b40"],
};

/** The league club a card plays for, if any. */
export function clubOfCard(save: LeagueSave | null | undefined, id: string) {
  return save?.clubs.find((c) => Object.values(c.slots).includes(id) || c.farm?.includes(id));
}

/** The kit a card wears: his league club's uniform, else a period kit for his real club. */
export function kitFor(save: LeagueSave | null | undefined, c: Card, away = false): Kit {
  const club = clubOfCard(save, c.id);
  return club ? kitFromUniform(uniformOf(club), away) : kitOf(c.team ?? c.stints[0]?.[0], c.year, away);
}

function Rects({ runs }: { runs: Run[] }) {
  return <>{runs.map(([x, y, w, col], i) => <rect key={i} x={x} y={y} width={w} height={1} fill={col} />)}</>;
}

/** The card portrait. */
export function Avatar({ card, kit, look, size = 84, backdrop = true, title, mug }: { card: Card; kit?: Kit; look?: Look; size?: number; backdrop?: boolean; title?: string; /** Head and shoulders only. */ mug?: boolean }) {
  const g = useContext(Ctx);
  const career = g?.pool?.byPerson.get(card.person);
  const l = useMemo(() => look ?? lookOf(card, career), [look, card, career]);
  const k = useMemo(() => kit ?? kitFor(g?.league, card), [kit, g?.league, card]);
  const runs = useMemo(() => portrait(l, k), [l, k]);
  const [sky, wall, grass] = BACK[l.era];
  const { w, h } = PORTRAIT;
  const vb = mug ? [5, 0, 14, 16] : [0, 0, w, h];
  return (
    <svg className={`avatar${mug ? " mug" : ""}`} width={size} height={(size * vb[3]!) / vb[2]!} viewBox={vb.join(" ")} shapeRendering="crispEdges" {...(title === "" ? { "aria-hidden": true } : { role: "img", "aria-label": title ?? `${card.name}: ${l.notes.join("; ")}` })}>
      {backdrop && <>
        <rect width={w} height={h} fill={sky} />
        <rect y={19} width={w} height={4} fill={wall} />
        <rect y={19} width={w} height={1} fill="#f2b53a" opacity={l.era === "pioneer" || l.era === "deadball" ? 0 : 0.7} />
        <rect y={23} width={w} height={h - 23} fill={grass} />
        <rect y={27} width={w} height={h - 27} fill="#b98a55" opacity={0.55} />
        {(l.era === "pioneer" || l.era === "deadball") && <rect width={w} height={h} fill="#7a5a2a" opacity={0.12} />}
      </>}
      <ellipse cx={12} cy={30.5} rx={7} ry={1.2} fill="#000" opacity={0.25} />
      <Rects runs={runs} />
    </svg>
  );
}

/** A small player on the field, centered on (x, y) at his feet, in feet units. */
export function FieldSprite({ look, kit, pose, helmet, x, y, scale = 1.35, flip }: { look: Look; kit: Kit; pose: Pose; helmet?: boolean; x: number; y: number; scale?: number; flip?: boolean }) {
  const runs = useMemo(() => fieldSprite(flip ? { ...look, lefty: !look.lefty } : look, kit, pose, helmet), [look, kit, pose, helmet, flip]);
  const { w, h } = FIELD;
  return (
    <g transform={`translate(${(x - (w * scale) / 2).toFixed(1)} ${(y - h * scale).toFixed(1)}) scale(${scale})`} shapeRendering="crispEdges">
      <ellipse cx={w / 2} cy={h - 0.5} rx={4.5} ry={1.4} fill="#000" opacity={0.3} />
      <Rects runs={runs} />
    </g>
  );
}
