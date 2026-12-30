import { useEffect, useMemo, useState } from "react";
import { sift, parseDt, fmtDt, Vitals } from "./core/sift";
import { Study } from "./core/study";

/** Paste one admission's notes, see what was found and what is still missing. The full text and vitals live in memory only; arrival and cited lines are saved with the review. */
export default function Paste({ text, setText, vitals, setVitals, arrival, setArrival, study, fill, msg, ai, exact, accept }: {
  text: string; setText: (t: string) => void; vitals: Vitals; setVitals: (v: Vitals) => void;
  arrival: string; setArrival: (a: string) => void; study: Study; fill: () => void; msg: string;
  ai: { msg: string; busy: boolean; run: (model: string) => void; stop: () => void; models: () => Promise<string[]> }; exact: number; accept: () => void }) {
  const res = useMemo(() => (text.trim() ? sift(text, { ...vitals, arrival }, { criteria: study.criteria }) : null), [text, vitals, arrival, study.criteria]);
  const [models, setModels] = useState<string[] | null>(null), [model, setModel] = useState("");
  const find = () => ai.models().then((m) => { setModels(m); setModel((x) => (m.includes(x) ? x : m[0] ?? "")); }, () => setModels(null));
  useEffect(() => { find(); }, []);
  const bad = (s?: string) => !!s?.trim() && !parseDt(s);
  const inp = (k: keyof Vitals, label: string, width: number) => <label className="small muted">{label} <input style={{ width }} value={vitals[k] ?? ""} onChange={(e) => setVitals({ ...vitals, [k]: e.target.value })} /></label>;
  return <>
    <div className="card">
      <h2>Paste chart</h2>
      <p className="muted small">Copy all in Epic and paste here. Add as many notes as you want, one after another, for this one admission only. The full paste stays in memory on this Mac and is gone when you leave this review. Only the one line behind each filled field is saved, encrypted, as its evidence.</p>
      <div className="row">
        <label className="small muted">Arrival <input style={{ width: 140 }} placeholder="12/01/2026 1432" value={arrival} onChange={(e) => setArrival(e.target.value)} /></label>
        {inp("discharge", "Discharge", 140)}{inp("age", "Age", 50)}{inp("hr", "Arrival HR", 50)}{inp("sbp", "Arrival SBP", 50)}
      </div>
      {(bad(arrival) || bad(vitals.discharge)) && <div className="err small">Unreadable date. Use MM/DD/YYYY HH:MM.</div>}
      <textarea readOnly={ai.busy} aria-label="Pasted chart" value={text} onChange={(e) => setText(e.target.value)} rows={10} placeholder="Paste labs, blood bank, MAR, H&P..." />
      {res && <div className="row" style={{ marginTop: 8 }}>
        {ai.busy ? <button className="stop" onClick={ai.stop}>Stop</button> : <>
          {model && <button className="primary" onClick={() => ai.run(model)}>Fill the whole form</button>}
          {models && models.length > 1 && <select value={model} onChange={(e) => setModel(e.target.value)}>{models.map((m) => <option key={m}>{m}</option>)}</select>}
          <button className="pill" onClick={fill}>Fill by keyword only</button>
          <button className="pill" onClick={() => setText("")}>Clear</button></>}
        {exact > 0 && !ai.busy && <button onClick={accept}>Accept {exact} exact matches</button>}
      </div>}
      {!model && <p className="muted small">Filling the whole form needs Ollama running on this Mac with a model installed (for example: ollama pull llama3.1:8b). Cloud models are never used. <button className="pill" onClick={find}>Check again</button></p>}
      {ai.msg && <p className="small">{ai.msg}</p>}
      {msg && <p className="muted small">{msg}</p>}
    </div>
    {res && <>
      <List title="Still need to find" items={res.needToFind} warn />
      <List title="Could not read, check in Epic" items={res.unreadable} warn />
      <List title="Does not add up" items={res.crosschecks} warn />
      {res.eligibility.length > 0 && <div className="card"><h2>Eligibility</h2>{res.eligibility.map((x, i) => <div key={i} className={x.status === "ok" ? "small" : "warn"}><b>{x.label}</b> ({x.kind}): {x.status}. {x.detail}</div>)}</div>}
      <div className="card"><h2>Lactates</h2>
        {res.lactates.length ? <table><thead><tr><th>Value</th><th>Collected</th><th>Window</th><th>Check</th></tr></thead><tbody>
          {res.lactates.map((l, i) => <tr key={i} title={l.src}><td>{l.value}</td><td>{fmtDt(l.time)}</td><td>{l.window}</td><td className="warn">{l.flags.join("; ")}</td></tr>)}
        </tbody></table> : <div className="muted small">None found in the pasted text.</div>}</div>
      <div className="card"><h2>Blood products</h2>
        {res.transfused.length > 0 && <table><thead><tr><th>Transfused (TXD)</th><th>Type</th><th>Crossmatch</th><th>Units</th></tr></thead><tbody>
          {res.transfused.map((t, i) => <tr key={i}><td>{t.product}</td><td>{t.bloodType}</td><td>{t.crossed}</td><td>{t.count}</td></tr>)}
        </tbody></table>}
        {res.bags.length > 0 && <table><thead><tr><th>MAR New Bag</th><th>Time</th><th>Window</th><th>Check</th></tr></thead><tbody>
          {res.bags.map((b, i) => <tr key={i} title={b.src}><td>{b.product}</td><td>{fmtDt(b.time)}</td><td>{b.window}</td><td className="warn">{b.flags.join("; ")}</td></tr>)}
        </tbody></table>}
        {!res.transfused.length && !res.bags.length && <div className="muted small">None found in the pasted text.</div>}
        {res.notCounted.map((n, i) => <div key={i} className="muted small">{n}</div>)}</div>
      <div className="card"><h2>Lines to read</h2>
        <p className="muted small">Every line that mentions these. A mention is not a yes: read it.</p>
        {Object.entries(res.linesToRead).map(([k, h]) => h.lines.length
          ? <details key={k}><summary>{k} ({h.lines.length + h.more})</summary>{h.lines.map((l, i) => <div key={i} className="mono small">{l}</div>)}{h.more > 0 && <div className="warn">+{h.more} more not shown</div>}</details>
          : <div key={k} className="muted small">{k}: no mention in the pasted text</div>)}</div>
    </>}
  </>;
}

function List({ title, items, warn }: { title: string; items: string[]; warn?: boolean }) {
  return items.length ? <div className="card"><h2>{title}</h2>{items.map((x, i) => <div key={i} className={warn ? "warn" : "small"}>{x}</div>)}</div> : null;
}
