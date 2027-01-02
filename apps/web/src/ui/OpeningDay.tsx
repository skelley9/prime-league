/**
 * The day the season starts by itself (D-209): the scoreboard that counts down
 * to it, for everyone in the league, and the sheet where the commissioner
 * picks the day.
 */
import { useEffect, useState } from "react";
import { useGame } from "../App.js";
import { draftDone } from "../game/dynasty.js";
import { badDay, calendarFile, dateWords, dayShort, dayWords, evenings, firstGames, fromBox, setOpening, timeWords, toBox, until } from "../game/opening.js";
import type { LeagueSave } from "../game/model.js";
import { siteNow } from "../game/version.js";
import { inviteLink } from "../online/cloud.js";
import { Sheet } from "./kit.js";

/** The time, kept current: by the second in the last hour before `at`, else a few times a minute. */
function useNow(at?: number): number {
  const [now, setNow] = useState(siteNow), close = at !== undefined && at - now < 3600_000;
  useEffect(() => {
    if (at === undefined) return;
    const t = window.setInterval(() => setNow(siteNow()), close ? 1000 : 10_000);
    return () => window.clearInterval(t);
  }, [at, close]);
  return now;
}

/** The scoreboard. Without a day set there is nothing to count: the commissioner gets a line offering one, and nobody else gets anything. */
export function OpeningDay({ save, boss }: { save: LeagueSave; boss: boolean }) {
  const at = save.opening?.at, now = useNow(at), [ask, setAsk] = useState(false);
  if (save.phase !== "build" || !save.online) return null;
  const sheet = ask && <OpeningSheet save={save} onClose={() => setAsk(false)} />;
  if (at === undefined) return !boss ? null : (
    <>
      <div className="od-none">
        <p><b>Opening Day</b> is when you press start. Or name the day now, and everyone has something to draft for.</p>
        <button className="btn small" onClick={() => setAsk(true)}>Set a date</button>
      </div>
      {sheet}
    </>
  );
  const t = until(at, now), two = (x: number) => String(x).padStart(2, "0");
  const cells: [string, string][] = t.d || t.h ? [[String(t.d), t.d === 1 ? "day" : "days"], [two(t.h), "hrs"], [two(t.m), "min"]] : [[two(t.m), "min"], [two(t.s), "sec"]];
  const first = firstGames(save.settings, at, save.opening!.tz);
  const remind = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([calendarFile(save, at, inviteLink(save.online!.code))], { type: "text/calendar;charset=utf-8" }));
    a.download = "opening-day.ics";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };
  return <>
    <section className="board opday" aria-label="Opening Day">
      <div className="od-when">
        <span className="px">Opening Day</span>
        <b>{dateWords(at)}</b>
        <span className="vt">{timeWords(at)}</span>
      </div>
      {now >= at ? <b className="od-play vt" role="status">Play ball!</b> : (
        <div className="od-count" role="timer" aria-label={`${t.words} to go`}>{cells.map(([n, w]) => <span key={w} aria-hidden="true"><b>{n}</b><small>{w}</small></span>)}</div>
      )}
      <div className="od-more">
        <span>{now >= at ? "The last rosters are being filled. The season opens here by itself." : `The season starts by itself then. Draft until the last minute.${first ? ` First games: ${dayShort(first)}.` : ""}`}</span>
        {now < at && <div className="row">
          <button className="btn small" onClick={remind}>Add to my calendar</button>
          {boss && <button className="btn small" onClick={() => setAsk(true)}>Change the day</button>}
        </div>}
      </div>
    </section>
    {sheet}
  </>;
}

/** One line for the invite sheet: the day, or that there isn't one yet, with the way to set it. */
export function OpeningLine({ save }: { save: LeagueSave }) {
  const at = save.opening?.at, [ask, setAsk] = useState(false);
  if (save.phase !== "build") return null;
  return <>
    <div className="od-line">
      <span><b>Opening Day</b>{at === undefined ? "You start the season when everyone's ready. Or set a date, and it goes out with the invite." : <span className="nw">{dayShort(at)}</span>}</span>
      <button className="btn small" onClick={() => setAsk(true)}>{at === undefined ? "Set a date" : "Change"}</button>
    </div>
    {ask && <OpeningSheet save={save} onClose={() => setAsk(false)} />}
  </>;
}

function OpeningSheet({ save, onClose }: { save: LeagueSave; onClose: () => void }) {
  const g = useGame(), was = save.opening?.at;
  const picks = evenings();
  const [at, setAt] = useState<number | null>(was ?? picks.find((x) => /^(Friday|Sunday)/.test(x.label))?.at ?? picks[0]!.at);
  const bad = badDay(at), other = at !== null && !picks.some((x) => x.at === at);
  const scheduled = save.settings.season.advance === "scheduled", first = at === null ? null : firstGames(save.settings, at);
  const keep = (to: number | null) => {
    void g.amend(save.id, (now) => (now.phase === "build" ? setOpening(now, to) : null));
    g.toast(to === null ? "No date: the season starts when you press start." : `Opening Day is ${dayWords(to)}. Everyone in the league sees it.`);
    onClose();
  };
  return (
    <Sheet title="Opening Day" onClose={onClose}>
      <div className="stack">
        <p style={{ margin: 0 }}>Name the day and the hour, and the season starts by itself. Until then everyone can draft, and change their minds.</p>
        <div className="od-picks" role="group" aria-label="When">
          {picks.map((x) => <button key={x.at} type="button" className="chip" aria-pressed={at === x.at} onClick={() => setAt(x.at)}>{x.label}</button>)}
        </div>
        <label className="field"><span>{other ? "Your own day and time" : "Or any day and time"}</span>
          <input type="datetime-local" value={at === null ? "" : toBox(at)} min={toBox(Date.now())} onChange={(e) => setAt(fromBox(e.target.value))} />
        </label>
        {bad ? <div className="note err" role="alert">{bad}</div> : <div className="note" role="status"><b>{dayWords(at!)}</b>, {until(at!).words} from now. Friends see it in their own time zone.{first ? ` The first games play ${dayShort(first)}.` : ""}</div>}
        <ul className="ticks">
          <li><b>Finished or not.</b> A club with open spots keeps the players it has, and the scouts fill the rest{draftDone(save) ? "" : ", after making any picks left in the rookie draft"}. Clubs nobody took play as CPU clubs.</li>
          <li><b>By itself.</b> It starts on any manager's phone or computer that has the league open then. If nobody's has, it starts when the first one comes by{scheduled ? ", and catches up on the games since" : ""}.</li>
          <li><b>Never stuck with it.</b> You can move the day, drop it or start sooner.</li>
        </ul>
        <div className="row">
          <button className="btn go big" disabled={!!bad || at === was} onClick={() => keep(at)}>{was === undefined ? "Set Opening Day" : "Move Opening Day"}</button>
          {was !== undefined && <button className="btn" onClick={() => keep(null)}>No date: I'll start it</button>}
        </div>
      </div>
    </Sheet>
  );
}
