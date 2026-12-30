// Chart sift: paste the notes for ONE admission (the index encounter) and get structured
// candidates plus a "need to find" list. Deterministic, offline, no model here; narrative
// fields only surface lines to read. Study-specific inclusion/exclusion criteria are passed in
// by the caller (loaded from a local study file), never hardcoded here, so nothing study-specific
// lives in this repo.
//
// Scope: the first admission is the index encounter (arrival through that discharge). Results
// dated after discharge are flagged out of scope. The caller pastes one admission's notes.

import { pickNumber } from "./extract";

export type Product = "Whole blood" | "PRBC" | "Plasma" | "Platelets" | "Cryo" | "UNKNOWN";
export type Window = "before arrival" | "0-4h" | "4-24h" | "after 24h" | "after discharge" | "unknown window";

export interface Lactate { value: string; columnDate: string | null; time: Date | null; window: Window; src: string; flags: string[] }
export interface Unit { id: string; product: Product; bloodType: string; status: string; uncrossed: boolean; header: string; src: string }
export interface Bag { product: Product; time: Date | null; window: Window; src: string; flags: string[] }
export interface TransfusedTotal { product: Product; crossed: "uncrossed" | "crossed (check)"; bloodType: string; count: number }
export type EligStatus = "ok" | "fail" | "need to find";
export interface Eligibility { label: string; kind: "include" | "exclude"; status: EligStatus; detail: string }
export interface LinesToRead { lines: string[]; more: number }
export interface SiftResult {
  arrival: Date | null;
  discharge: Date | null;
  eligibility: Eligibility[];
  lactates: Lactate[];
  bags: Bag[];
  transfused: TransfusedTotal[];
  notCounted: string[];
  unreadable: string[];
  crosschecks: string[];
  linesToRead: Record<string, LinesToRead>;
  needToFind: string[];
}
export interface Vitals { arrival?: string; discharge?: string; hr?: string; sbp?: string; age?: string }

// Inclusion/exclusion rules, supplied by the caller from a local study file. No study specifics here.
export type Rule =
  | { label: string; kind: "include" | "exclude"; test: "shockIndex"; min: number }
  | { label: string; kind: "include" | "exclude"; test: "ageRange"; min: number; max: number }
  | { label: string; kind: "include" | "exclude"; test: "termPresent"; term: string }
  | { label: string; kind: "include" | "exclude"; test: "prbcWithin"; window: Window };

const RE_DT = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})[ ,]+(?:at )?(\d{1,2}):?(\d{2})\s*([AaPp][Mm])?/;
/** Parse "MM/DD/YY[YY] HH:MM[am/pm]" (24h or 12h). Returns a UTC Date for stable windowing, or null. */
export function parseDt(s: string | undefined | null): Date | null {
  const m = s && s.match(RE_DT);
  if (!m) return null;
  let y = +m[3]; if (y < 100) y += 2000;
  let hr = +m[4]; const ap = m[6]?.toLowerCase();
  if (ap === "pm" && hr < 12) hr += 12;
  if (ap === "am" && hr === 12) hr = 0;
  const d = new Date(Date.UTC(y, +m[1] - 1, +m[2], hr, +m[5]));
  // Date.UTC rolls 02/31 or 25:00 over to another day; an impossible date is unreadable, not a different one.
  return hr > 23 || +m[5] > 59 || d.getUTCMonth() !== +m[1] - 1 || d.getUTCDate() !== +m[2] ? null : d;
}
export const fmtDt = (d: Date | null): string => (d ? d.toISOString().slice(0, 16).replace("T", " ") : "no time");
const sameYmd = (d: Date, mdy: string): boolean => {
  const t = parseDt(mdy.replace(/[()]/g, "").trim() + " 00:00");
  return !!t && t.getUTCFullYear() === d.getUTCFullYear() && t.getUTCMonth() === d.getUTCMonth() && t.getUTCDate() === d.getUTCDate();
};

export function windowOf(t: Date | null, arrival: Date | null, discharge: Date | null = null): Window {
  if (!t || !arrival) return "unknown window";
  if (discharge && t.getTime() > discharge.getTime()) return "after discharge";
  const h = (t.getTime() - arrival.getTime()) / 36e5;
  return h < 0 ? "before arrival" : h <= 4 ? "0-4h" : h <= 24 ? "4-24h" : "after 24h";
}

export function productOf(p: string): Product {
  if (/whole blood|\bWB\b/i.test(p)) return "Whole blood";
  if (/platelet|\bplt\b|\bPPH\b/i.test(p)) return "Platelets"; // before "red", so "leukoreduced" never wins
  if (/cryo/i.test(p)) return "Cryo";
  if (/plasma|\bFFP\b|\bPLS\b|\bTP\b/i.test(p)) return "Plasma";
  if (/\bP?RBC\b|^RC\b|packed red|red cell|\bred\b/i.test(p)) return "PRBC";
  return "UNKNOWN";
}

const numbersIn = (cell: string): string[] => (cell.replace(/-?\d+(?:\.\d+)?\s*-\s*-?\d+(?:\.\d+)?/g, " ").match(/-?\d+(?:\.\d+)?/g) || []);
const stripRange = (s: string): string => s.replace(/-?\d+(?:\.\d+)?\s*-\s*-?\d+(?:\.\d+)?/g, " ");
// A lactate component header line starts with the analyte name. "Will trend lactate" or
// "Lactated Ringers" must not qualify.
const isLactateName = (s: string): boolean => /^(POC\s+|Venous\s+|Arterial\s+)?(Lactic Acid|Lactate)\b/i.test(s.trim()) && !/lactated ringer|\bLR\b/i.test(s);

/** Lactate values paired to their table column dates. Captures every value on a multi-column row,
 *  never grabs a neighbouring analyte, and never attaches a collected time that is not clearly this
 *  value's. Values it cannot time or read are surfaced, not dropped. */
export function parseLactates(text: string, arrival: Date | null, discharge: Date | null = null): { lactates: Lactate[]; unreadable: string[] } {
  const lines = text.split(/\r?\n/), out: Lactate[] = [], unreadable: string[] = [], seen = new Set<string>();
  let colDates: (string | null)[] = []; // column date by tab index, e.g. "1/1/30"
  let pending: { value: string; columnDate: string | null; uncertain: boolean; src: string }[] = [];
  let prevMeaningful = "";
  const flush = (reason: string) => { for (const p of pending) unreadable.push(`Lactate ${p.value}${p.columnDate ? ` (${p.columnDate})` : ""} ${reason}`); pending = []; };

  for (const raw of lines) {
    const s = raw, t = s.trim(), cells = s.split("\t");

    // A lactate written inline in prose: confirm by hand, never auto-timed.
    if (/\bLactic Acid\b|\bLactate\b/i.test(s) && !/lactated ringer/i.test(s) && /mmol\/?L/i.test(s) && /\d/.test(s)) {
      const n = (s.match(/(-?\d+(?:\.\d+)?)\s*mmol/i) || [])[1] ?? "value";
      unreadable.push(`Lactate ${n} written in a note ("${t.slice(0, 60)}"): confirm the value and find its collected time`);
      if (t) prevMeaningful = t; continue;
    }

    const isHeader = /\(\s*\d{1,2}\/\d{1,2}\/\d{2,4}\s*\)/.test(s) || /Ref Range/i.test(s);
    if (isHeader) {
      if (pending.length) flush("has no collected time (a new result column started): find it");
      colDates = cells.map((c) => (c.match(/\(?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})\s*\)?/) || [])[1] ?? null);
      if (t) prevMeaningful = t; continue;
    }

    if (/mmol\/?L/i.test(s) && isLactateName(prevMeaningful)) {
      if (cells.length <= 1) {
        const nums = numbersIn(s);
        if (nums.length > 1) unreadable.push(`Lactate row has several numbers and no columns, cannot tell which is the value: ${t.slice(0, 80)}`);
        else if (nums.length === 1) { const pk = pickNumber(stripRange(s)); if (pk) pending.push({ value: pk.value, columnDate: colDates.filter(Boolean).length === 1 ? colDates.find(Boolean)! : null, uncertain: pk.uncertain, src: t }); }
      } else {
        cells.forEach((cell, i) => {
          const nums = numbersIn(cell);
          if (nums.length > 1) { unreadable.push(`Lactate cell has several numbers ("${cell.trim()}"): ${t.slice(0, 60)}`); return; }
          if (nums.length === 1) { const pk = pickNumber(stripRange(cell)); if (pk) pending.push({ value: pk.value, columnDate: colDates[i] ?? null, uncertain: pk.uncertain, src: t }); }
        });
      }
      if (t) prevMeaningful = t; continue;
    }

    const c = s.match(/Specimen Collected:\s*([^\t]*)/i);
    if (c && pending.length) {
      const collected = parseDt(c[1]);
      const dateCount: Record<string, number> = {};
      for (const d of colDates) if (d) dateCount[d] = (dateCount[d] ?? 0) + 1;
      const distinctDates = Object.keys(dateCount).length;
      for (const p of pending) {
        const flags: string[] = []; let time: Date | null = null;
        if (p.columnDate && dateCount[p.columnDate] > 1) flags.push("two results share this column date: find this value's own collected time");
        else if (collected && p.columnDate && sameYmd(collected, p.columnDate)) time = collected;
        else if (collected && (!p.columnDate || distinctDates <= 1)) time = collected;
        else flags.push("collected time is for another column: find this value's own collected time");
        if (p.uncertain) flags.push(`reads "${p.value}": check it`);
        const w = windowOf(time, arrival, discharge);
        if (w === "after discharge") flags.push("dated after discharge: out of the index encounter");
        if (time) { const key = (p.columnDate ?? "") + "|" + fmtDt(time) + "|" + p.value; if (seen.has(key)) continue; seen.add(key); }
        out.push({ value: p.value, columnDate: p.columnDate, time, window: w, src: p.src, flags });
      }
      pending = []; colDates = [];
      if (t) prevMeaningful = t; continue;
    }

    if (t) prevMeaningful = t;
  }
  if (pending.length) flush('has no "Specimen Collected" time: find it');
  return { lactates: out.sort((a, b) => (a.time?.getTime() ?? Infinity) - (b.time?.getTime() ?? Infinity)), unreadable };
}

/** Blood bank units, counted once by unit number, TXD winning. Rows that look transfused but have
 *  no readable unit number are surfaced rather than dropped. */
export function parseUnits(text: string): { units: Unit[]; unreadable: string[] } {
  const u: Record<string, Unit> = {}, unreadable: string[] = [];
  let waiver = false, header = "";
  for (const s of text.split(/\r?\n/)) {
    if (/^\s*(Emergency Release|Type and|Type &|Prepare|Crossmatch)/i.test(s)) { waiver = /emergency release/i.test(s); header = s.trim(); }
    if (/ISSUED ON WAIVER|COMPATIBILITY UNKNOWN/i.test(s)) waiver = true;
    const st = s.match(/\b(TXD|EXP\/REL|SEL|ISS)\b/), bt = s.match(/\b(AB|A|B|O)\s?(POS|NEG)\b/);
    const id = s.match(/\bW\d{10,}\b/);
    if (!st) continue;
    if (!id) { if (/\bTXD\b/.test(s)) unreadable.push(`Transfused row with no readable unit number: ${s.trim()}`); continue; }
    const rest = s.slice(s.indexOf(id[0]) + id[0].length).trim();
    const r: Unit = {
      id: id[0], product: productOf(rest), bloodType: bt ? bt[1] + (bt[2].toUpperCase() === "POS" ? "+" : "-") : "?",
      status: st[1], uncrossed: waiver || /ON WAIVER|UNKNOWN/i.test(s), header, src: s.trim(),
    };
    const k = r.id + r.product;
    if (!u[k] || r.status === "TXD") u[k] = r;
  }
  return { units: Object.values(u), unreadable };
}

/** MAR "New Bag" infusion times. The product is the order name on the line above "Ordered Dose:",
 *  and only counts as a blood product when that line says "Transfuse". No carry-over between orders. */
export function parseNewBags(text: string, arrival: Date | null, discharge: Date | null = null): Bag[] {
  const lines = text.split(/\r?\n/), out: Bag[] = [];
  let orderProduct: Product | null = null, orderIsTransfuse = false, prevMeaningful = "";
  for (const raw of lines) {
    const s = raw.trim();
    if (/Ordered Dose:/i.test(s)) {
      const m = prevMeaningful.match(/Transfuse\s+(.+)/i);
      orderIsTransfuse = !!m; orderProduct = m ? productOf(m[1]) : null;
    }
    const n = s.match(/New Bag\s*[:\-]?\s*(.*)/i);
    if (n) {
      const time = parseDt(n[1]); const flags: string[] = [];
      if (!orderIsTransfuse) flags.push("New Bag not under a Transfuse order: confirm it is a blood product");
      const w = windowOf(time, arrival, discharge);
      if (w === "after discharge") flags.push("dated after discharge");
      out.push({ product: orderIsTransfuse ? (orderProduct ?? "UNKNOWN") : "UNKNOWN", time, window: w, src: s, flags });
    }
    if (s) prevMeaningful = s;
  }
  return out;
}

// Generic clinical "lines to read" terms. Not study-specific. Callers may add their own via mergeTerms.
export const TERMS: Record<string, string> = {
  "Antiplatelet / anticoagulant": "aspirin|\\bASA\\b|clopidogrel|plavix|warfarin|apixaban|eliquis|rivaroxaban|xarelto|dabigatran|enoxaparin|heparin",
  "Transfer": "\\btransfer(?:red)?\\b",
  "Arrest": "\\barrest\\b|\\bCPR\\b|\\bPEA\\b|thoracotomy",
  "Head injury": "intracranial|\\bICH\\b|hemorrhage|contusion|skull fracture|CT head|\\bAIS\\b",
  "TXA": "\\bTXA\\b|tranexamic",
  "PCC": "kcentra|\\bPCC\\b|prothrombin complex",
  "MTP": "\\bMTP\\b|massive transfusion",
  "FAST": "\\bE?FAST\\b",
  "Type and screen": "type and screen|type & screen|antibody screen",
  "Intubation": "intubat|extubat",
  "Substance use": "\\bsubstance\\b|methamphetamine|amphetamine|fentanyl|cocaine|\\bDAST\\b",
  "Smoking": "smok|tobacco",
  "GCS": "\\bGCS\\b",
};
/** Escape a word the user types so it is matched literally when learned as a term. */
export const escapeTerm = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Combine learned words with the defaults by OR, so teaching a word never deletes the built-in one.
 *  Learned words are escaped and matched literally; blank words are ignored. */
export function mergeTerms(base: Record<string, string>, extra: Record<string, string>): Record<string, string> {
  const out = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    const e = escapeTerm(String(v).trim());
    if (!e) continue;
    out[k] = out[k] ? `${out[k]}|${e}` : e;
  }
  return out;
}

export function termHits(text: string, terms: Record<string, string>): Record<string, LinesToRead> {
  const lines = text.split(/\r?\n/), out: Record<string, LinesToRead> = {};
  for (const [k, p] of Object.entries(terms)) {
    let re: RegExp; try { re = new RegExp(p, "i"); } catch { out[k] = { lines: [], more: 0 }; continue; }
    const all = [...new Set(lines.map((s) => s.trim()).filter((s) => s && re.test(s)))];
    out[k] = { lines: all.slice(0, 15), more: Math.max(0, all.length - 15) };
  }
  return out;
}

function evalEligibility(rules: Rule[], v: Vitals, hits: Record<string, LinesToRead>, configured: (t: string) => boolean, hasPrbcIn: (w: Window) => boolean): Eligibility[] {
  const hr = +(v.hr ?? ""), sbp = +(v.sbp ?? ""), age = +(v.age ?? "");
  // include: met -> ok, not met -> fail. exclude: met -> fail (excluded), not met -> ok.
  const map = (kind: "include" | "exclude", met: boolean | null): EligStatus => (met === null ? "need to find" : kind === "include" ? (met ? "ok" : "fail") : (met ? "fail" : "ok"));
  return rules.map((r): Eligibility => {
    if (r.test === "shockIndex") {
      if (!(hr > 0 && sbp > 0)) return { label: r.label, kind: r.kind, status: "need to find", detail: "arrival HR and SBP" };
      const si = hr / sbp; return { label: r.label, kind: r.kind, status: map(r.kind, si >= r.min), detail: `shock index ${si.toFixed(2)}` };
    }
    if (r.test === "ageRange") {
      if (!v.age || !Number.isFinite(age)) return { label: r.label, kind: r.kind, status: "need to find", detail: "age" };
      return { label: r.label, kind: r.kind, status: map(r.kind, age >= r.min && age <= r.max), detail: `age ${age}` };
    }
    if (r.test === "prbcWithin") {
      const met = hasPrbcIn(r.window);
      return met ? { label: r.label, kind: r.kind, status: map(r.kind, true), detail: `PRBC within ${r.window}` }
        : { label: r.label, kind: r.kind, status: "need to find", detail: `confirm PRBC within ${r.window}` };
    }
    // termPresent: a mention is never auto-decided; a human reads it.
    if (!configured(r.term)) return { label: r.label, kind: r.kind, status: "need to find", detail: `"${r.term}" not searched (no pattern configured)` };
    const present = (hits[r.term]?.lines.length ?? 0) > 0;
    if (r.kind === "include") return { label: r.label, kind: r.kind, status: "need to find", detail: present ? "mention found: confirm" : `no ${r.term} found yet` };
    return { label: r.label, kind: r.kind, status: "need to find", detail: present ? "mention found: read it" : "read the H&P to rule it out" };
  });
}

export function sift(text: string, v: Vitals = {}, opts: { criteria?: Rule[]; extraTerms?: Record<string, string> } = {}): SiftResult {
  const arrival = parseDt(v.arrival), discharge = parseDt(v.discharge);
  const { lactates, unreadable: lacUnread } = parseLactates(text, arrival, discharge);
  const bags = parseNewBags(text, arrival, discharge);
  const { units, unreadable: unitUnread } = parseUnits(text);
  const tx = units.filter((x) => x.status === "TXD");

  const totals: Record<string, TransfusedTotal> = {};
  for (const x of tx) {
    const crossed = x.uncrossed ? "uncrossed" : "crossed (check)";
    const k = `${x.product}|${crossed}|${x.bloodType}`;
    (totals[k] ??= { product: x.product, crossed, bloodType: x.bloodType, count: 0 }).count++;
  }
  const notCounted = units.filter((x) => x.status !== "TXD").map((x) => `${x.id} ${x.product} ${x.status} (not counted, status is ${x.status})`);

  const crosschecks: string[] = [];
  for (const p of ["Whole blood", "PRBC", "Plasma", "Platelets", "Cryo"] as Product[]) {
    const n = tx.filter((x) => x.product === p).length;
    const m = bags.filter((x) => x.product === p && x.window !== "after discharge").length;
    if (n !== m) crosschecks.push(`${p}: ${n} TXD unit(s) in the blood bank but ${m} MAR New Bag time(s). Reconcile.`);
  }

  const terms = mergeTerms(TERMS, opts.extraTerms ?? {});
  const linesToRead = termHits(text, terms);
  const hasPrbcIn = (w: Window) => tx.some((x) => x.product === "PRBC") && bags.some((x) => x.product === "PRBC" && x.window === w);
  const eligibility = evalEligibility(opts.criteria ?? [], v, linesToRead, (term) => term in terms, hasPrbcIn);

  const needToFind: string[] = [];
  if (!arrival) needToFind.push("Arrival date and time (MM/DD/YY HH:MM). Time windows are unknown without it.");
  if (!discharge) needToFind.push("Discharge date and time, so post-discharge results can be excluded.");
  if (!lactates.length && !lacUnread.length) needToFind.push("A lactate with a collected time.");
  for (const l of lactates) if (!l.time) needToFind.push(`Collected time for lactate ${l.value}${l.columnDate ? ` (${l.columnDate})` : ""}.`);

  return { arrival, discharge, eligibility, lactates, bags, transfused: Object.values(totals), notCounted, unreadable: [...lacUnread, ...unitUnread], crosschecks, linesToRead, needToFind };
}
