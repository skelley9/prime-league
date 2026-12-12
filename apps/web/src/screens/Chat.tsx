/**
 * League chat (D-116): a message board for everyone in an online league, live.
 */
import { useEffect, useRef, useState } from "react";
import { useGame } from "../App.js";
import { deleteChat, loadChat, sendChat, watchChat, type ChatMessage } from "../online/cloud.js";
import { InviteSheet, SignIn } from "./Join.js";

const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};

export function Chat() {
  const g = useGame();
  const save = g.league!;
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const id = save.online?.id;
  const me = g.account;

  useEffect(() => {
    if (!id || !me) return;
    let off = () => {};
    let alive = true;
    loadChat(id).then((m) => alive && setMsgs(m)).catch((e) => alive && setErr(e instanceof Error ? e.message : String(e)));
    watchChat(id, {
      add: (m) => setMsgs((cur) => (cur && !cur.some((x) => x.id === m.id) ? [...cur, m] : cur)),
      remove: (rid) => setMsgs((cur) => cur?.filter((x) => x.id !== rid) ?? cur),
    }).then((f) => { if (alive) off = f; else f(); }).catch(() => {});
    return () => { alive = false; off(); };
  }, [id, me?.id]);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs?.length]);

  if (!save.settings.social.chat) return <div className="wrap section narrow"><h1>Chat</h1><p className="lead">The commissioner turned chat off for this league.</p></div>;
  if (!g.online) return <div className="wrap section narrow"><h1>Chat</h1><p className="lead">Chat works in online leagues, and online play isn't on for this copy of the site.</p></div>;
  if (!me) return <div className="wrap section narrow"><h1>Chat</h1><SignIn why="Sign in to talk with your league." /></div>;
  if (!id) return (
    <div className="wrap section narrow">
      <h1>Chat</h1>
      <p className="lead">Chat lives with the league online. Put this league online and invite your friends: everyone in it can talk here, live.</p>
      <div className="row"><button className="btn go big" onClick={() => setInvite(true)}>Put it online and invite</button></div>
      {invite && <InviteSheet onClose={() => setInvite(false)} />}
    </div>
  );

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); setErr(null);
    try { await sendChat(id, me, text); setText(""); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const boss = save.online?.owner === me.id;

  return (
    <div className="wrap section narrow chatpage">
      <h1>Clubhouse chat</h1>
      <p className="muted small" style={{ marginTop: -8 }}>Everyone in {save.name} sees this. Be a good sport.</p>
      <div className="chatlog" aria-live="polite">
        {msgs === null && !err && <p className="muted">Loading…</p>}
        {msgs?.length === 0 && <p className="muted">No messages yet. Talk some trash.</p>}
        {msgs?.map((m, i) => {
          const mine = m.user_id === me.id;
          const head = i === 0 || msgs[i - 1]!.user_id !== m.user_id || Date.parse(m.created_at) - Date.parse(msgs[i - 1]!.created_at) > 10 * 60000;
          return (
            <div key={m.id} className={`msg${mine ? " mine" : ""}`}>
              {head && <div className="who"><b>{m.name}</b> <span>{when(m.created_at)}</span></div>}
              <div className="bubble">{m.body}{(mine || boss) && <button className="del" aria-label="Delete message" title="Delete" onClick={() => deleteChat(m.id).then(() => setMsgs((cur) => cur?.filter((x) => x.id !== m.id) ?? cur)).catch((e) => g.toast(String(e instanceof Error ? e.message : e)))}>×</button>}</div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {err && <div className="note err" role="alert">{err}</div>}
      <form className="chatin" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea aria-label="Message" rows={2} maxLength={1000} value={text} placeholder="Say something…" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} />
        <button className="btn go" disabled={busy || !text.trim()}>Send</button>
      </form>
    </div>
  );
}
