import { describe, it, expect } from "vitest";
import { groupRows, parseOcrOutput, findCandidates, toNorm, excludeRects, boxAtPoint } from "./extract";
import { RedcapField } from "./redcap";
const F = (o: Partial<RedcapField>): RedcapField => ({ variable: "x", form: "f", section: "", type: "text", label: "", choices: [], note: "", validation: "", min: "", max: "", identifier: false, branching: "", required: false, ...o });

describe("ocr rows", () => {
  it("joins table cells on the same row, top to bottom", () => {
    expect(groupRows([
      { y: 0.5, x: 0.6, h: 0.02, conf: 1, text: "4.1 mmol/L" }, { y: 0.505, x: 0.1, h: 0.02, conf: 1, text: "Lactate" },
      { y: 0.8, x: 0.1, h: 0.02, conf: 1, text: "Header" },
    ])).toEqual(["Header", "Lactate | 4.1 mmol/L"]);
  });
  it("parses sidecar output", () => {
    const r = parseOcrOutput("0.5\t0.1\t0.02\t0.9\t0.1\tLactate\n0.5\t0.5\t0.02\t0.3\t0.05\t2.2\n");
    expect(r.rows).toEqual(["Lactate | 2.2"]); expect(r.lowConf).toBe(1);
  });
});

describe("candidates", () => {
  const lines = ["Lactate | 12/01/2026 1630 | 2.0 mmol/L", "Lactate | 12/01/2026 1432 | 4.1 mmol/L", "Lactate order placed 12/01/2026 1400", "Sodium | 140"];
  it("numbers ranked by time, skipping stamps, honoring exclude", () => {
    const c = findCandidates(lines, F({ validation: "number" }), { variable: "x", primary: [], secondary: [], terms: ["lactate"], exclude: ["order placed"] });
    expect(c.map((x) => x.value)).toEqual(["4.1", "2.0"]);
    expect(c[0].time).toBe("12/01/2026 1432");
  });
  it("yes/no with negation", () => {
    const s = { variable: "x", primary: [], secondary: [], terms: ["TXA"] };
    expect(findCandidates(["TXA 1 g IV given 1432"], F({ type: "yesno" }), s)[0].value).toBe("1");
    const n = findCandidates(["TXA not given per surgeon"], F({ type: "yesno" }), s)[0];
    expect(n.value).toBe("0"); expect(n.negated).toBe(true);
  });
  it("choices and dates", () => {
    const s = { variable: "x", primary: [], secondary: [], terms: ["mechanism"] };
    expect(findCandidates(["Mechanism: Blunt MVC"], F({ type: "radio", choices: [{ code: "1", label: "Blunt" }, { code: "2", label: "Penetrating" }] }), s)[0].value).toBe("1");
    expect(findCandidates(["Arrival 12/01/2026 1432"], F({ validation: "datetime_mdy" }), { ...s, terms: ["arrival"] })[0].value).toBe("12/01/2026 1432");
  });
  it("no terms, no guesses", () => { expect(findCandidates(lines, F({}), undefined)).toEqual([]); });
  it("number cleanup: thousands, letters glued to digits, comparators", () => {
    const num = (line: string, terms: string[]) => findCandidates([line], F({ validation: "number" }), { variable: "x", primary: [], secondary: [], terms });
    // thousands separator kept as one value, comma stripped for REDCap
    expect(num("EBL | 1,200 mL", ["ebl"])[0].value).toBe("1200");
    // "A1c" is a test name, not the value: skip the glued digit, take the real number
    expect(num("Hemoglobin A1c 6.5", ["hemoglobin"])[0].value).toBe("6.5");
    // OCR read 10.2 as 1O.2 (letter O): do not silently emit "1" or "2"
    expect(num("Lactate 1O.2 mmol/L", ["lactate"])).toEqual([]);
    // comparator value can't be stored as a plain number: keep it but flag for review
    const lt = num("Troponin <0.01", ["troponin"])[0];
    expect(lt.value).toBe("<0.01"); expect(lt.uncertain).toBe(true);
    // a clean number is confident
    expect(num("Sodium | 140", ["sodium"])[0].uncertain).toBeFalsy();
    // a value with a glued unit is the value, not skipped
    expect(num("Lactate 4.1mmol/L (0.5-2.2)", ["lactate"])[0].value).toBe("4.1");
    expect(num("EBL 500mL, 2 L crystalloid", ["ebl"])[0].value).toBe("500");
    // times and dates near the value are not read as the value
    expect(num("Lactate | 14:32 | 4.1", ["lactate"])[0].value).toBe("4.1");
    expect(num("Lactate 12/01/26 4.1", ["lactate"])[0].value).toBe("4.1");
    expect(num("Lactate 12/01/2026 14:32:10 4.1", ["lactate"])[0].value).toBe("4.1");
    // garbled number stops the search, never grabs the reference range
    expect(num("Lactate 1O.2 (0.5-2.2)", ["lactate"])).toEqual([]);
  });
});

describe("ignore ChartPilot's own window", () => {
  it("normalizes and filters by box center (Vision y is bottom-up)", () => {
    const r = toNorm({ x: 1920, y: 0, w: 960, h: 1080 }, { x: 0, y: 0, w: 3840, h: 2160 }); // right half, top half
    expect(r).toEqual({ x: 0.5, y: 0, w: 0.25, h: 0.5 });
    const kept = excludeRects([
      { y: 0.9, x: 0.55, w: 0.1, h: 0.02, conf: 1, text: "inside (top area)" },
      { y: 0.2, x: 0.55, w: 0.1, h: 0.02, conf: 1, text: "below window" },
      { y: 0.9, x: 0.1, w: 0.1, h: 0.02, conf: 1, text: "left of window" },
    ], [r]);
    expect(kept.map((o) => o.text)).toEqual(["below window", "left of window"]);
  });
});

describe("boxAtPoint", () => {
  // Vision y is the center from the bottom; a label near the top of the screen has a high y.
  const obs = [
    { text: "Chart Review", x: 0.1, y: 0.7, w: 0.12, h: 0.03, conf: 1 }, // center top-down y = 0.3
    { text: "Labs", x: 0.3, y: 0.65, w: 0.06, h: 0.03, conf: 1 }, // center top-down y = 0.35
  ];
  it("returns the label under the cursor point (top-left normalized)", () => {
    expect(boxAtPoint(obs, 0.15, 0.3)?.text).toBe("Chart Review");
    expect(boxAtPoint(obs, 0.32, 0.35)?.text).toBe("Labs");
  });
  it("returns null when the cursor is not on any text", () => {
    expect(boxAtPoint(obs, 0.8, 0.8)).toBeNull();
  });
});
