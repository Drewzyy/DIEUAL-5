import { describe, expect, it } from "vitest";
import { CASES, gradePractice, practiceDict } from "./practice";
import { findCandidates } from "./extract";
import { validateValue } from "./validate";

describe("practice patients", () => {
  const dict = practiceDict();
  it("has a clean form and an answer for every field", () => {
    expect(dict.warnings).toEqual([]);
    for (const c of CASES) expect(Object.keys(c.answers).sort()).toEqual(dict.fields.map((f) => f.variable).sort());
  });
  it("every answer in the chart is offered as a suggestion and is valid", () => {
    for (const c of CASES) for (const f of dict.fields) {
      const got = findCandidates(c.chart.split("\n"), f, { variable: f.variable, primary: [], secondary: [], terms: [f.label] }).map((x) => x.value);
      const want = c.answers[f.variable];
      if (want === "") expect(got).toEqual([]);
      else { expect(got, `${c.id} ${f.variable}`).toContain(want); expect(validateValue(f, want).ok).toBe(true); }
    }
  });
  it("accepts a value after the app reformats it", () => {
    const f = dict.fields.find((x) => x.variable === "surgery_date")!, c = CASES[0];
    const e = { surgery_date: { state: "POPULATED", value: validateValue(f, c.answers.surgery_date).value! } };
    expect(gradePractice(c, e)).toMatchObject({ right: 1, wrong: [] });
  });
  it("grades right, wrong, empty and unverified", () => {
    const c = CASES[1];
    const all = Object.fromEntries(Object.entries(c.answers).map(([k, v]) => [k, v ? { state: "POPULATED", value: v } : { state: "NOT_FOUND", value: "" }]));
    expect(gradePractice(c, all).right).toBe(6);
    const g = gradePractice(c, { ...all, creatinine: { state: "POPULATED", value: "1.8" }, drain: { state: "UNVERIFIED", value: "1" }, approach: { state: "", value: "" } });
    expect(g).toMatchObject({ right: 3, wrong: ["drain", "creatinine"], empty: ["approach"] });
  });
});
