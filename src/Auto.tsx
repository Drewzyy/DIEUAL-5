import { useEffect, useState } from "react";
import { Obs, excludeRects, parseObs, Rect, toNorm } from "./core/extract";

const core = () => import("@tauri-apps/api/core");
const ev = () => import("@tauri-apps/api/event");
export const isTauri = () => "__TAURI_INTERNALS__" in window;
export const invoke = async <T,>(cmd: string, args: object = {}) => (await core()).invoke<T>(cmd, args as Record<string, unknown>);

/** Normalized rects of ChartPilot's own windows on the main display, so we never read or click ourselves. */
export async function ownRects(): Promise<Rect[]> {
  const { getAllWebviewWindows } = await import("@tauri-apps/api/webviewWindow");
  const { primaryMonitor } = await import("@tauri-apps/api/window");
  const m = await primaryMonitor(); if (!m) return [];
  const mon = { x: m.position.x, y: m.position.y, w: m.size.width, h: m.size.height };
  const out: Rect[] = [];
  for (const w of await getAllWebviewWindows()) {
    if (w.label === "overlay" || !(await w.isVisible()) || (await w.isMinimized())) continue;
    const p = await w.outerPosition(), s = await w.outerSize();
    out.push(toNorm({ x: p.x, y: p.y, w: s.width, h: s.height }, mon));
  }
  return out;
}
export async function cursorPos(): Promise<{ x: number; y: number }> {
  const [x, y] = await invoke<[number, number]>("cursor_pos");
  return { x, y };
}
export async function readScreen(onlyIfChanged = false): Promise<Obs[] | "UNCHANGED" | "NO_SCREEN_PERMISSION"> {
  const out = await invoke<string>("capture_text", { mode: "screen", onlyIfChanged });
  if (out === "UNCHANGED" || out === "NO_SCREEN_PERMISSION") return out;
  return excludeRects(parseObs(out), await ownRects());
}

export function Overlay() {
  useEffect(() => { document.documentElement.classList.add("clear"); }, []);
  return <div className="vignette" />; // no text: overlay must never be read as chart text
}

export function Control() {
  const [s, setS] = useState("Starting"), [halted, setHalted] = useState("");
  useEffect(() => {
    let a: () => void = () => {}, b: () => void = () => {};
    ev().then(async ({ listen }) => {
      a = await listen<string>("cp-status", (e) => setS(e.payload));
      b = await listen<string>("cp-stop", (e) => setHalted(e.payload));
    });
    return () => { a(); b(); };
  }, []);
  const stop = async (why: string) => { await invoke("auto_set", { run: false }); setHalted(why); };
  return <div className="control">
    <div className="small"><span className="dot" style={{ background: "var(--o)" }} />{halted ? "Stopped. You have control." : "ChartPilot is working"}</div>
    <div className="muted small" style={{ minHeight: 30 }}>{halted ? "Resume from the ChartPilot window." : s}</div>
    <div className="row" style={{ margin: 0 }}>
      <button className="takeover" onClick={() => stop("takeover")}>TAKEOVER</button>
      <button className="stop" onClick={() => stop("stop")}>STOP</button>
    </div>
    <div className="muted" style={{ fontSize: 10 }}>Cmd+Shift+. or move the mouse also stops it</div>
  </div>;
}
