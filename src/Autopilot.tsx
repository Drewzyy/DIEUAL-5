import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { bridgeInfo, bridgeTake, bridgeSetPlan, bridgeClearPlan } from "./core/bridge";
import type { ReviewState } from "./Review";
import { pretty } from "./core/study";

export interface InboxMsg { kind: string; [k: string]: any }
export interface FillReport { filled?: string[]; mismatched?: string[]; missing?: string[]; blank?: string[]; url?: string }

/** Polls the local bridge and routes what the Chrome extension sends. Mounted once in App so messages are never lost. */
export function useBridgeInbox(handle: (m: InboxMsg) => void) {
  const ref = useRef(handle); ref.current = handle; // keep latest handler without resubscribing the interval
  useEffect(() => {
    let on = true;
    const tick = async () => {
      let msgs: any[] = []; try { msgs = await bridgeTake(); } catch { return; } // bridge not running
      for (const m of msgs) { if (!m || typeof m !== "object") continue; try { ref.current(m.kind === "result" ? { ...(m.data ?? {}), kind: "result" } : m); } catch { /* one bad message must not drop the rest */ } }
    };
    const id = setInterval(() => on && tick(), 1500);
    return () => { on = false; clearInterval(id); };
  }, []);
}

export function Pairing() {
  const [info, setInfo] = useState<{ port: number; token: string; running: boolean } | null>(null), [msg, setMsg] = useState("");
  const [dir, setDir] = useState("");
  useEffect(() => { bridgeInfo().then(setInfo).catch(() => setInfo(null)); }, []);
  useEffect(() => { if ("__TAURI_INTERNALS__" in window) { invoke<string>("ext_dir").then(setDir).catch(() => {}); } }, []);
  return <>
    <div className="card"><h3>Chrome extension connection</h3>
    {!info?.running ? <div className="muted small">The connection only runs in the installed Mac app.</div> : <>
      <div className="small">Pairing code: <span className="mono">{info.token}</span></div>
      <div className="row"><button className="primary" onClick={async () => { try { await navigator.clipboard.writeText(info.token); setMsg("Copied. In Chrome, click the ChartPilot extension, paste it in Pairing code, click Save."); } catch { setMsg("Select the code above and press Cmd+C."); } }}>Copy pairing code</button>
        <span className="muted small">The code changes each time ChartPilot opens, so pair again after a restart.</span></div>
      {msg && <div className="ok small">{msg}</div>}</>}
    {dir && <div className="small" style={{ marginTop: 8 }}>Extension folder: <span className="mono">{dir}</span>
      <div className="muted">Load the extension in Chrome from this folder once (chrome://extensions, Developer mode, Load unpacked). After that, app updates refresh it for you.</div>
      <div className="row"><button onClick={() => revealItemInDir(dir).catch(() => setMsg("Could not open the folder. Open it from the path above."))}>Open folder</button>
        <button onClick={async () => { try { await navigator.clipboard.writeText(dir); setMsg("Folder path copied. In Chrome: chrome://extensions, Developer mode, Load unpacked, paste it."); } catch { setMsg("Select the path above and press Cmd+C."); } }}>Copy path</button></div></div>}
    </div>
  </>;
}

/** Values the review has filled (POPULATED) become the plan the extension types into REDCap. */
export const planFrom = (study: string, r: ReviewState) => ({
  study, record: r.id, form: r.form,
  values: Object.fromEntries(Object.entries(r.entries).filter(([, e]) => e.state === "POPULATED" && e.value !== "").map(([k, e]) => [k, e.value])),
});

export function AutopilotPanel({ study, r, report, hasForm, practice, go }: { study: string; r: ReviewState | null; report: FillReport | null; hasForm: boolean; practice: boolean; go: (tab: "Reviews" | "REDCap form") => void }) {
  const [msg, setMsg] = useState(""), [sent, setSent] = useState("");
  const plan = r ? planFrom(study, r) : null, n = plan ? Object.keys(plan.values).length : 0;
  const now = plan ? JSON.stringify(plan) : "";
  // The first thing still missing. The main button always does that thing, so it is never a dead button.
  const next = practice ? { why: "This is a practice patient, so there is nothing to send to REDCap. Pick a real study at the top when you're ready.", label: "Back to practice", run: () => go("Reviews") }
    : !hasForm ? { why: "This study has no REDCap form yet, so ChartPilot doesn't know which fields to fill.", label: "Add the REDCap form", run: () => go("REDCap form") }
    : !r ? { why: "Open the patient's review first.", label: "Open a review", run: () => go("Reviews") }
    : !n ? { why: `Record ${r.id} has no accepted values yet. Accept at least one field in the review.`, label: "Go to the review", run: () => go("Reviews") }
    : null;
  const send = async () => {
    if (!("__TAURI_INTERNALS__" in window)) { setMsg("Not sent: this only works in the installed Mac app."); return; }
    try { await bridgeSetPlan({ plan }); setSent(now); setMsg(""); } catch (e) { setMsg(`Not sent: ${e instanceof Error ? e.message : String(e)}`); }
  };
  const step = (done: boolean, text: string) => <li className={done ? "ok" : ""}>{done ? "Done: " : ""}{text}</li>;
  return <div className="card"><h3>REDCap autopilot</h3>
    <p className="small">This fills your REDCap form in Chrome with values you already accepted. It doesn't click through Epic.</p>
    <ol className="small">
      {step(hasForm, "Add the REDCap form")}
      {step(!!r, r ? `Open a review (${r.id})` : "Open a review")}
      {step(n > 0, `Accept values in the review (${n} so far)`)}
      {step(!!sent && sent === now, "Send them to Chrome")}
      <li>In Chrome, open the same record in REDCap, click the ChartPilot extension, then <b>Autopilot on this tab</b>. Check the page and save it yourself.</li>
    </ol>
    {next && <div className="warn">{next.why}</div>}
    <div className="row">
      {next ? <button className="primary" onClick={next.run}>{next.label}</button> : <button className="primary" onClick={send}>Send {n} values to Chrome</button>}
      <button onClick={async () => { try { await bridgeClearPlan(); setSent(""); setMsg("Cleared."); } catch (e) { setMsg(`Not cleared: ${e instanceof Error ? e.message : String(e)}`); } }}>Clear</button>
    </div>
    {sent && (sent === now ? <div className="ok small">Sent. Now go to Chrome and do the last step.</div> : <div className="warn">The review changed since you sent it. Send again.</div>)}
    {msg && <div className="small">{msg}</div>}
    {report && <div className="small"><b>Last fill</b>: {report.filled?.length ?? 0} filled
      {!!report.mismatched?.length && <span className="err">, check: {report.mismatched.map(pretty).join(", ")}</span>}
      {!!report.missing?.length && <span className="muted">, not on that page: {report.missing.map(pretty).join(", ")}</span>}
      {!!report.blank?.length && <span className="muted">, left blank for you: {report.blank.join(", ")}</span>}</div>}
  </div>;
}
