import type { ReactNode } from "react";
import { useGame, type View } from "../App.js";

/** A link in running text to another page of the game. It wraps like the words around it, which a button can't. */
export function Go({ to, children }: { to: View; children: ReactNode }) {
  const g = useGame();
  return <a className="linkish" href={`#${to}`} onClick={(e) => { e.preventDefault(); g.go(to); }}>{children}</a>;
}
