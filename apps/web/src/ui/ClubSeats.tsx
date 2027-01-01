/**
 * Every club in the league as a seat: who has it (you, a friend, the CPU or an
 * open seat waiting for a friend) and how far along its roster is (not
 * started, drafting, set). Shown in the invite sheet and the draft room.
 */
import { table } from "@prime/season";
import { PENNANTS, whose, type LeagueSave } from "../game/model.js";
import { cpuDraftsLast } from "../game/league.js";
import { slotsFor } from "../game/rules.js";
import { runLine } from "../game/skippers.js";
import { useState } from "react";
import { useGame } from "../App.js";
import { releaseClub, runs } from "../online/merge.js";
import { handLeague } from "../online/cloud.js";

export type SeatKind = "you" | "friend" | "device" | "open" | "cpu";

export interface Seat { idx: number; name: string; manager: string; kind: SeatKind; picked: number; total: number; stage: "empty" | "drafting" | "set" | "done"; /** Its record, once games are being played. */ rec?: string }

const invitedKey = (id: string) => `pl-invited:${id}`;
/** Remember that this league's invite went out (shared or copied) on this device. */
export function markInvited(leagueId: string): void { try { localStorage.setItem(invitedKey(leagueId), String(Date.now())); } catch { /* storage off */ } }
export function invited(leagueId: string): boolean { try { return !!localStorage.getItem(invitedKey(leagueId)); } catch { return false; } }

export function seats(s: LeagueSave, uid: string | null | undefined): Seat[] {
  const st = s.phase === "build" ? undefined : s.season;
  const rec = new Map((st ? table(st) : []).map((r) => [r.club, `${r.w}-${r.l}`]));
  return s.clubs.map((c, idx) => {
    const total = slotsFor(s.settings, c).length;
    const picked = Math.min(total, Object.keys(c.slots).length);
    const kind: SeatKind = runs(s, c, uid) ? "you" : c.uid ? "friend" : c.human ? "device" : s.online && s.phase === "build" ? "open" : "cpu";
    return { idx, name: c.name, manager: c.manager, kind, picked, total, stage: picked === 0 ? "empty" : picked >= total ? (c.ready || !c.human ? "done" : "set") : "drafting", ...(rec.has(c.id) ? { rec: rec.get(c.id) } : {}) };
  });
}

const WHO: Record<SeatKind, string> = { you: "You", friend: "Friend", device: "This device", open: "Open seat", cpu: "CPU" };

export function ClubSeats({ save, uid, compact, manage }: { save: LeagueSave; uid: string | null | undefined; compact?: boolean; /** Offer "give it back" and "open this seat" (D-190). */ manage?: boolean }) {
  const g = useGame();
  const [sure, setSure] = useState<string | null>(null);
  const list = seats(save, uid);
  const boss = !!save.online && !!uid && save.online.owner === uid;
  const mine = list.filter((x) => x.kind === "you").length;
  // A manager can leave their club, and the commissioner can open a quiet friend's seat (D-190), in season too (D-191).
  const action = (x: Seat): string | null => {
    if (!manage || compact || !save.online || !uid) return null;
    if (x.kind === "you") return boss && mine <= 1 ? null : "Give it back";
    if (x.kind === "friend" && boss) return "Open this seat";
    return null;
  };
  const release = async (x: Seat) => {
    const id = save.clubs[x.idx]!.id;
    if (sure !== id) { setSure(id); return; }
    setSure(null);
    try { await g.commit(releaseClub(save, id, uid!)); g.toast(x.kind === "you" ? `The ${x.name} are back with the CPU. Anyone with the code can take them.` : `The ${whose(x.name)} seat is open: the CPU runs them until somebody with the code takes over.`); }
    catch (e) { g.toast(e instanceof Error ? e.message : String(e)); }
  };
  /** The commissioner hands the job to another manager (D-191): a league doesn't end because one person got busy. */
  const promote = async (x: Seat) => {
    const id = save.clubs[x.idx]!.id;
    if (sure !== `boss:${id}`) { setSure(`boss:${id}`); return; }
    setSure(null);
    try { await handLeague(save.online!.id, id); await g.fresh(); g.toast(`${x.manager} is the commissioner now.`); }
    catch (e) { g.toast(e instanceof Error ? e.message : String(e)); }
  };
  const people = list.filter((x) => x.kind === "you" || x.kind === "friend" || x.kind === "device").length;
  const open = list.filter((x) => x.kind === "open").length;
  const out = invited(save.id);
  const stageText = (x: Seat) => (x.kind === "open" ? (out ? "Invite out" : "Waiting for a friend") : x.stage === "done" ? (x.kind === "cpu" ? "Roster set" : "Done drafting") : x.stage === "set" ? "Roster full" : x.kind === "cpu" && cpuDraftsLast(save.settings) ? "Drafts last" : x.stage === "drafting" ? "Drafting" : "Not started");
  return (
    <div className="seats">
      <p className="help" style={{ margin: "0 0 8px" }}>
        <b>{people}</b> of {list.length} clubs run by people{open ? <> · <b>{open}</b> open seat{open === 1 ? "" : "s"}: a friend takes one with the code; any still open at Opening Day play as CPU clubs</> : save.online && save.phase !== "build" && people < list.length ? <> · the CPU runs the rest, and a friend with the code can take one over any time</> : ""}.
      </p>
      <ol className="seatlist" aria-label="Clubs in this league">
        {list.map((x) => (
          <li key={x.idx} className={`seat ${x.kind}`}>
            <i className="sw" style={{ background: PENNANTS[save.clubs[x.idx]!.color % PENNANTS.length]![0] }} aria-hidden="true" />
            <span className="who">
              <b>{x.name}</b>
              {!compact && <small>{x.kind === "open" ? "Anyone with the invite code" : runLine(save, save.clubs[x.idx]!, g.pool)}{save.online && save.clubs[x.idx]!.uid === save.online.owner ? " · commissioner" : ""}</small>}
            </span>
            <span className={`tag k-${x.kind}`}>{WHO[x.kind]}</span>
            {x.rec ? <span className="stage rec">{x.rec}</span> : (
              <span className={`stage s-${x.kind === "open" ? "open" : x.stage}`} title={`${x.picked} of ${x.total} roster spots filled`}>
                {stageText(x)}
                {x.kind !== "open" && <span className="bar" aria-hidden="true"><span style={{ width: `${(100 * x.picked) / Math.max(1, x.total)}%` }} /></span>}
              </span>
            )}
            {action(x) && (
              <span className="seat-act">
                <button type="button" className={`btn small ${sure === save.clubs[x.idx]!.id ? "warn" : ""}`} onClick={() => void release(x)}>
                  {sure === save.clubs[x.idx]!.id ? `Tap again: ${x.kind === "you" ? "leave the" : "remove the manager of the"} ${x.name}` : action(x)}
                </button>
                {boss && x.kind === "friend" && (
                  <button type="button" className={`btn small ${sure === `boss:${save.clubs[x.idx]!.id}` ? "warn" : ""}`} onClick={() => void promote(x)}>
                    {sure === `boss:${save.clubs[x.idx]!.id}` ? `Tap again: ${x.manager} runs the league, not you` : "Make commissioner"}
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
