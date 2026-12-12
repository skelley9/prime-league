/**
 * The manager profile (D-101): a name and a pennant kept on this device, used
 * as the default for every new league, with a career read from the league
 * index. It is the local stand-in for an online account: when accounts come,
 * the same fields move to the server and the career is computed there.
 */
export interface Profile { name: string; color: number; created: number }

const KEY = "pl-profile";

export function loadProfile(): Profile | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Profile>;
    if (typeof p.name !== "string") return null;
    return { name: p.name.slice(0, 40), color: Number.isInteger(p.color) ? p.color! : 0, created: p.created ?? Date.now() };
  } catch { return null; }
}

export function saveProfile(p: Profile) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage off: the profile lasts this visit */ }
}

/** A league's settings handed to the new-league wizard ("New league like this"). */
const TEMPLATE = "pl-template";
export function setTemplate(t: { settings: unknown; presetId: string; name: string }) {
  try { sessionStorage.setItem(TEMPLATE, JSON.stringify(t)); } catch { /* ignore */ }
}
export function takeTemplate<T>(): { settings: T; presetId: string; name: string } | null {
  try {
    const raw = sessionStorage.getItem(TEMPLATE);
    if (!raw) return null;
    sessionStorage.removeItem(TEMPLATE);
    return JSON.parse(raw);
  } catch { return null; }
}

/** "3 min ago", "yesterday", "Mar 4". */
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  if (s < 2 * 86400) return "yesterday";
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} days ago`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: new Date(t).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" });
}
