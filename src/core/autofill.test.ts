import { describe, it, expect } from "vitest";
import { autofill, localModels, chartLines, pickLines, readReply, whyCheck, OLLAMA } from "./autofill";
import type { RedcapField } from "./redcap";

// Invented data only.
const F = (variable: string, p: Partial<RedcapField> = {}): RedcapField => ({ variable, label: variable, form: "f", section: "", type: "text", choices: [], note: "", validation: "", min: "", max: "", identifier: false, branching: "", required: false, ...p });
const YN = [{ code: "1", label: "Yes" }, { code: "0", label: "No" }];
const json = (x: unknown) => new Response(JSON.stringify(x));
const fake = (reply: (body: any) => unknown, models: any[] = [{ name: "m:8b" }]) => {
  const calls: { url: string; body: any }[] = [];
  return { calls, fetch: async (url: string, init?: RequestInit) => {
    if (url.endsWith("/api/tags")) return json({ models });
    const body = JSON.parse(String(init!.body)); calls.push({ url, body });
    const r = reply(body); return r instanceof Response ? r : json({ message: { content: JSON.stringify(r) } });
  } };
};
const base = { model: "m:8b", termsFor: (f: RedcapField) => [f.label], strategy: () => undefined };

describe("chart text stays on this Mac", () => {
  const cloud = [{ name: "big:cloud" }, { name: "x", remote_host: "https://ollama.com" }, { name: "y", remote_model: "z" }, { name: "m:8b" }];
  it("never lists cloud models", async () => expect(await localModels(fake(() => ({}), cloud).fetch)).toEqual(["m:8b"]));
  it("refuses a cloud model and sends nothing", async () => {
    const f = fake(() => ({}), cloud);
    await expect(autofill({ ...base, ...f, model: "x", text: "a", fields: [F("a")] })).rejects.toThrow("does not run on this Mac");
    expect(f.calls).toEqual([]);
  });
  it("only talks to loopback, and never asks for identifier fields", async () => {
    const f = fake(() => ({ answers: [] }));
    await autofill({ ...base, ...f, text: "Hgb 9", fields: [F("mrn", { identifier: true }), F("hgb")] });
    expect(OLLAMA).toBe("http://127.0.0.1:11434"); expect(f.calls.every((c) => c.url.startsWith(OLLAMA))).toBe(true);
    expect(JSON.stringify(f.calls[0].body)).not.toContain("mrn");
  });
});

describe("replies are checked, not trusted", () => {
  const lines = ["Hemoglobin 9.1 g/dL", "Denies tobacco use", "Arrived 01/02/30 1432"];
  const read = (fs: RedcapField[], answers: unknown[]) => readReply({ answers }, fs, lines, [0, 1, 2]);
  it("uses the real line as evidence and passes a literal match", () =>
    expect(read([F("hgb", { validation: "number" })], [{ variable: "hgb", value: "9.1", line: 0 }]).answers).toEqual([{ variable: "hgb", value: "9.1", excerpt: lines[0], check: "" }]));
  it("rejects a made-up line and a value REDCap would refuse", () => {
    const r = read([F("a"), F("b", { type: "yesno", choices: YN })], [{ variable: "a", value: "x", line: 99 }, { variable: "b", value: "maybe", line: 0 }]);
    expect(r.answers).toEqual([]); expect(r.rejected.length).toBe(2);
  });
  it("flags a value that is not on the line, and any yes/no reading", () => {
    const r = read([F("hgb", { validation: "number" }), F("smoke", { type: "yesno", choices: YN })], [{ variable: "hgb", value: "1", line: 0 }, { variable: "smoke", value: "1", line: 1 }]);
    expect(r.answers.every((a) => a.check)).toBe(true);
  });
  it("matches dates across formats and flags the wrong one", () => {
    const f = F("arr", { validation: "datetime_ymd" });
    expect(read([f], [{ variable: "arr", value: "01/02/30 1432", line: 2 }]).answers[0]).toMatchObject({ value: "01/02/2030 1432", check: "" });
    expect(read([f], [{ variable: "arr", value: "2030-01-02 14:33", line: 2 }]).answers[0].check).toContain("not on the cited line");
  });
  it("always sends lactate and blood product fields to a person", () => {
    expect(whyCheck(F("lac_1", { label: "First lactate" }), "5.2", "Lactate 5.2")).toContain("Lactate");
    expect(whyCheck(F("prbc_4h", { label: "PRBC units" }), "4", "PRBC 4")).toContain("Blood product");
  });
  it("flags a line with two numbers", () => expect(whyCheck(F("hr"), "90", "HR 90 BP 80")).toContain("more than one number"));
});

describe("long charts and failures", () => {
  it("cuts long paragraphs without losing words", () => expect(chartLines("word ".repeat(300)).join(" ").split(/\s+/).length).toBe(300));
  it("keeps every field's lines when the chart is too big", () => {
    const lines = Array.from({ length: 500 }, (_, i) => (i === 400 ? "sodium 140" : `potassium filler ${i}`));
    const got = pickLines(lines, [["potassium"], ["sodium"]], 2000);
    expect(got).toContain(400); expect(got.length).toBeLessThan(500);
  });
  it("reports fields from a failed batch and keeps the rest", async () => {
    let n = 0;
    const f = fake((b) => (n++ ? { answers: [{ variable: "v8", value: "9", line: 0 }] } : new Response("x", { status: 500 })));
    const r = await autofill({ ...base, ...f, text: "v8 9", fields: Array.from({ length: 9 }, (_, i) => F(`v${i}`)) });
    expect(r.failed.length).toBe(8); expect(r.answers.map((a) => a.variable)).toEqual(["v8"]);
  });
  it("stops when cancelled", async () => {
    const c = new AbortController(); c.abort();
    await expect(autofill({ ...base, ...fake(() => ({})), signal: c.signal, text: "a", fields: [F("a")] })).rejects.toThrow();
  });
});
