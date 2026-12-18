/**
 * Every club in the league as a seat: who has it (you, a friend, the CPU or an
 * open seat waiting for a friend) and how far along its roster is (not
 * started, drafting, set). Shown in the invite sheet and the draft room.
 */
import { PENNANTS, type LeagueSave } from "../game/model.js";
import { slotsFor } from "../game/rules.js";
import { runs } from "../online/merge.js";

export type SeatKind = "you" | "friend" | "device" | "open" | "cpu";

export interface Seat { idx: number; name: string; manager: string; kind: SeatKind; picked: number; total: number; stage: "empty" | "drafting" | "set" | "done" }

const invitedKey = (id: string) => `pl-invited:${id}`;
/** Remember that this league's invite went out (shared or copied) on this device. */
export function markInvited(leagueId: string): void { try { localStorage.setItem(invitedKey(leagueId), String(Date.now())); } catch { /* storage off */ } }
export function invited(leagueId: string): boolean { try { return !!localStorage.getItem(invitedKey(leagueId)); } catch { return false; } }

export function seats(s: LeagueSave, uid: string | null | undefined): Seat[] {
  return s.clubs.map((c, idx) => {
    const total = slotsFor(s.settings, c).length;
    const picked = Math.min(total, Object.keys(c.slots).length);
    const kind: SeatKind = runs(s, c, uid) ? "you" : c.uid ? "friend" : c.human ? "device" : s.online && s.phase === "build" ? "open" : "cpu";
    return { idx, name: c.name, manager: c.manager, kind, picked, total, stage: picked === 0 ? "empty" : picked >= total ? (c.ready || !c.human ? "done" : "set") : "drafting" };
  });
}

const WHO: Record<SeatKind, string> = { you: "You", friend: "Friend", device: "This device", open: "Open seat", cpu: "CPU" };

export function ClubSeats({ save, uid, compact }: { save: LeagueSave; uid: string | null | undefined; compact?: boolean }) {
  const list = seats(save, uid);
  const people = list.filter((x) => x.kind === "you" || x.kind === "friend" || x.kind === "device").length;
  const open = list.filter((x) => x.kind === "open").length;
  const out = invited(save.id);
  const stageText = (x: Seat) => (x.kind === "open" ? (out ? "Invite out" : "Waiting for a friend") : x.stage === "done" ? (x.kind === "cpu" ? "Roster set" : "Done drafting") : x.stage === "set" ? "Roster full" : x.stage === "drafting" ? "Drafting" : "Not started");
  return (
    <div className="seats">
      <p className="help" style={{ margin: "0 0 8px" }}>
        <b>{people}</b> of {list.length} clubs run by people{open ? <> · <b>{open}</b> open seat{open === 1 ? "" : "s"}: a friend takes one with the code; any still open at Opening Day play as CPU clubs</> : ""}.
      </p>
      <ol className="seatlist" aria-label="Clubs in this league">
        {list.map((x) => (
          <li key={x.idx} className={`seat ${x.kind}`}>
            <i className="sw" style={{ background: PENNANTS[save.clubs[x.idx]!.color % PENNANTS.length]![0] }} aria-hidden="true" />
            <span className="who">
              <b>{x.name}</b>
              {!compact && <small>{x.kind === "open" ? "Anyone with the invite code" : x.manager}</small>}
            </span>
            <span className={`tag k-${x.kind}`}>{WHO[x.kind]}</span>
            <span className={`stage s-${x.kind === "open" ? "open" : x.stage}`} title={`${x.picked} of ${x.total} roster spots filled`}>
              {stageText(x)}
              {x.kind !== "open" && <span className="bar" aria-hidden="true"><span style={{ width: `${(100 * x.picked) / Math.max(1, x.total)}%` }} /></span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
