/**
 * Pixel-art trophies (D-143), drawn on a 16x16 grid with hard edges: the
 * championship cup, the MVP star, a baseball on a stand for pitching awards
 * a bat for hitting awards and a bronze plaque for the Hall of Fame. Gold for winners, silver for runners-up.
 */
export type TrophyKind = "cup" | "star" | "ball" | "bat" | "plaque";

const ART: Record<TrophyKind, string[]> = {
  cup: [
    "..oooooooooooo..",
    "oooyyggggggggooo",
    "o.oygggggggggo.o",
    "o.oygggggggggo.o",
    ".ooygggggggggoo.",
    "..ooygggggggoo..",
    "....oygggggo....",
    ".....oggggo.....",
    "......oggo......",
    "......oggo......",
    ".....oggggo.....",
    "....oooooooo....",
    "....obbbbbbo....",
    "...obbwwwwbbo...",
    "...obbbbbbbbo...",
    "...oooooooooo...",
  ],
  star: [
    ".......oo.......",
    "......oyyo......",
    "......oygo......",
    ".....oygggo.....",
    "ooooooygggoooooo",
    "oyyyyygggggggggo",
    ".oyyyggggggggo..",
    "..oyggggggggo...",
    "...ogggggggo....",
    "...oggggggggo...",
    "..ogggooogggo...",
    "..oggo...oggo...",
    ".oggo.....oggo..",
    ".ogo.......ogo..",
    ".oo.........oo..",
    "................",
  ],
  ball: [
    "................",
    ".....oooooo.....",
    "...oowwwwwwoo...",
    "..owwrwwwwrwwo..",
    "..owrwwwwwwrwo..",
    ".owwrwwwwwwrwwo.",
    ".owwrwwwwwwrwwo.",
    ".owwrwwwwwwrwwo.",
    "..owrwwwwwwrwo..",
    "..owwrwwwwrwwo..",
    "...oowwwwwwoo...",
    ".....oooooo.....",
    "......oggo......",
    "....oggggggo....",
    "...obbbbbbbbo...",
    "...oooooooooo...",
  ],
  bat: [
    "............oo..",
    "...........onno.",
    "..........onno..",
    ".........onno...",
    "........onno....",
    ".......onno.....",
    "......onno......",
    ".....onno.......",
    "....obbo........",
    "...obbo.........",
    "..oyo...........",
    "................",
    "....oooooooo....",
    "...oggggggggo...",
    "...obbbbbbbbo...",
    "...oooooooooo...",
  ],
  plaque: [
    ".....oooooo.....",
    "..ooonnnnnnooo..",
    ".onnnnnnnnnnnno.",
    ".onbbboooobbbno.",
    ".onbboggggobbno.",
    ".onbbogyygobbno.",
    ".onboooooooobno.",
    ".onbbonnnnobbno.",
    ".onbbonnnnobbno.",
    ".onbonnnnnnobno.",
    ".onbbbbbbbbbbno.",
    ".onbggggggggbno.",
    ".onbbbbbbbbbbno.",
    ".onbbggggggbbno.",
    ".onnnnnnnnnnnno.",
    "..oooooooooooo..",
  ],
};

const GOLD = { g: "#F2B53A", y: "#FFE08A" }, SILVER = { g: "#AEB4BA", y: "#EEF1F4" };
const FIXED: Record<string, string> = { o: "#1B1D1A", b: "#6B4A2B", w: "#EDE6D3", r: "#B3362B", n: "#C8955A" };

export function Trophy({ kind, size = 64, silver, label }: { kind: TrophyKind; size?: number; silver?: boolean; label?: string }) {
  const pal = { ...FIXED, ...(silver ? SILVER : GOLD) } as Record<string, string>;
  const rects: React.ReactNode[] = [];
  ART[kind].forEach((row, y) => {
    for (let x = 0; x < 16; x++) {
      const c = row[x];
      if (c && c !== "." && pal[c]) rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={pal[c]} />);
    }
  });
  return (
    <svg className={`trophy${silver ? " silver" : ""}`} viewBox="0 0 16 16" width={size} height={size} shapeRendering="crispEdges" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {rects}
    </svg>
  );
}

/** Which trophy an award gets. */
export function trophyFor(title: string): TrophyKind {
  if (/hall of fame/i.test(title)) return "plaque";
  if (/champion|title|pennant/i.test(title)) return "cup";
  if (/cy young|reliever|pitch/i.test(title)) return "ball";
  if (/slugger|triple crown|batting/i.test(title)) return "bat";
  return "star";
}
