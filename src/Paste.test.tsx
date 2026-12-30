// @vitest-environment happy-dom
import { it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import Review, { newReview, exampleStudy } from "./Review";
import type { Dictionary } from "./core/redcap";

// Invented data only.
const TEXT = `Lactate, Blood
Ref Range & Units\t(1/1/30)
Lactic Acid

0.5 - 2.0 mmol/L\t5.2 High
Specimen Collected: 01/01/30 10:10\tLast Resulted: 01/01/30 10:41
Hemoglobin 9.1 g/dL
Denies tobacco use`;
const field = (variable: string, label: string) => ({ variable, form: "f", type: "text", label, choices: [], validation: "", branching: "", required: false });
const dict = { forms: ["f"], fields: [field("hgb", "Hemoglobin")] } as unknown as Dictionary;

function mount() {
  const h = { saved: null as any, writes: 0 };
  function Host() {
    const [r, setR] = useState(newReview("R1", "f")); h.saved = r;
    return <Review dict={dict} study={exampleStudy} setStudy={() => {}} r={r} setR={(f) => { h.writes++; setR(f); }} rules={{ version: 0, rules: [], history: [] }} learn={() => {}} log={() => {}} />;
  }
  const el = document.createElement("div"); document.body.append(el);
  const root = createRoot(el); flushSync(() => root.render(<Host />));
  const click = (t: string) => flushSync(() => [...el.querySelectorAll("button")].find((b) => b.textContent === t)!.click());
  const type = (n: HTMLInputElement | HTMLTextAreaElement, v: string) => flushSync(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(n), "value")!.set!.call(n, v); n.dispatchEvent(new Event("input", { bubbles: true })); });
  return Object.assign(h, { el, root, click, type });
}
let reply: () => Promise<unknown> = async () => ({ answers: [] }), models = [] as { name: string }[];
beforeEach(() => { models = []; vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify(url.endsWith("/api/tags") ? { models } : { message: { content: JSON.stringify(await reply()) } }))); });
const tick = () => new Promise((r) => setTimeout(r, 30));
it("sifts pasted text, lists gaps, fills fields as unverified, and never stores the paste", () => {
  const h = mount(), { el, click, type, root } = h;
  click("Paste chart");
  type(el.querySelector("textarea")!, TEXT);
  type(el.querySelector("input[placeholder='12/01/2026 1432']")!, "01/01/30 0900");
  expect(el.textContent).toContain("5.2"); expect(el.textContent).toContain("0-4h");
  expect(el.textContent).toContain("Discharge date and time");
  expect(el.textContent).toContain("Denies tobacco use");
  click("Fill by keyword only");
  expect(h.saved.entries.hgb).toMatchObject({ value: "9.1", state: "UNVERIFIED" });
  expect(JSON.stringify(h.saved)).not.toContain("tobacco");
  click("Transfusion"); expect(el.textContent).not.toContain("Unreadable time");
  click("Paste chart"); expect(el.querySelector("textarea")!.value).toContain("Hemoglobin");
  root.unmount();
});

it("fills the form from the local model, reveals branched fields, and accepts exact matches in one click", async () => {
  models = [{ name: "m:8b" }]; let n = 0;
  dict.fields = [field("hgb", "Hemoglobin"), { ...field("hgb_note", "Tobacco"), branching: "[hgb] = '9.1'" }] as any;
  reply = async () => ({ answers: n++ ? [{ variable: "hgb_note", value: "none", line: 6 }, { variable: "hgb_note", value: "x", line: 99 }] : [{ variable: "hgb", value: "9.1", line: 5 }] });
  const h = mount(); h.click("Paste chart"); h.type(h.el.querySelector("textarea")!, TEXT); await tick();
  h.click("Fill the whole form"); await tick();
  expect(n).toBe(2); // second pass for the revealed field
  expect(h.saved.entries.hgb).toMatchObject({ value: "9.1", state: "UNVERIFIED", check: "", excerpt: "Hemoglobin 9.1 g/dL" });
  h.click("Accept 1 exact matches"); expect(h.saved.entries.hgb.state).toBe("POPULATED");
  h.root.unmount();
});

it("writes nothing if the review is closed while the model is answering", async () => {
  models = [{ name: "m:8b" }]; let done!: (x: unknown) => void; reply = () => new Promise((r) => (done = r));
  const h = mount(); h.click("Paste chart"); h.type(h.el.querySelector("textarea")!, TEXT); await tick();
  h.click("Fill the whole form"); await tick(); const before = h.writes;
  h.root.unmount(); done({ answers: [{ variable: "hgb", value: "9.1", line: 5 }] }); await tick();
  expect(h.writes).toBe(before);
});
