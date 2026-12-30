import { describe, it, expect } from "vitest";
import { sift, parseDt, productOf, parseLactates, mergeTerms, TERMS, Rule } from "./sift";

// Invented, de-identified examples in Epic's line layout. Nothing here is a real patient or a real study.
const LAB = `Lactate, Blood
Component
Ref Range & Units\t(1/2/30)\t(1/1/30)
Lactic Acid

0.5 - 2.0 mmol/L\t1.8\t5.2 High

Specimen Collected: 01/02/30 03:10\tLast Resulted: 01/02/30 03:41`;

const MAR = `Transfuse RBC
Ordered Dose: 1 Units
New Bag 01/01/30 2215
Transfuse Plasma
Ordered Dose: 1 Units
New Bag 01/01/30 2231`;

const BB = `Emergency Release Red Cells
ISSUED ON WAIVER
Unit Number\tProduct\tBlood Type\tStatus
W000000000001\tRC,LR\tO POS\tTXD
W000000000002\tRC,LR\tO POS\tEXP/REL
Specimen Collected: 01/01/30 21:50`;

const NOTES = [LAB, MAR, BB].join("\n\n");
const V = { arrival: "01/01/30 21:40", discharge: "01/05/30 12:00", hr: "120", sbp: "90", age: "40" };

describe("sift parsing", () => {
  const R = sift(NOTES, V);

  it("reads arrival", () => {
    expect(R.arrival && R.arrival.toISOString().slice(0, 16)).toBe("2030-01-01T21:40");
  });

  it("captures every lactate on a multi-column row, pairing values to column dates", () => {
    expect(R.lactates.map((l) => l.value).sort()).toEqual(["1.8", "5.2"]); // the earlier fix dropped 5.2
    const first = R.lactates.find((l) => l.value === "1.8")!;
    expect(first.window).toBe("4-24h");
    const high = R.lactates.find((l) => l.value === "5.2")!;
    expect(high.time).toBeNull();
    expect(high.flags.join(" ")).toMatch(/another column/);
    expect(R.needToFind.join(" ")).toMatch(/Collected time for lactate 5\.2/);
  });

  it("blood bank: counts TXD only, once by unit number, flagged uncrossed", () => {
    expect(R.transfused).toEqual([{ product: "PRBC", crossed: "uncrossed", bloodType: "O+", count: 1 }]);
    expect(R.notCounted.join(" ")).toMatch(/W000000000002.*EXP\/REL/);
  });

  it("New Bag products come from the Transfuse order above, no carry-over", () => {
    expect(R.bags.map((b) => `${b.product} ${b.window}`)).toEqual(["PRBC 0-4h", "Plasma 0-4h"]);
    expect(R.bags.every((b) => b.flags.length === 0)).toBe(true);
  });

  it("cross-checks TXD count against New Bag count per product", () => {
    expect(R.crosschecks.join(" ")).toMatch(/Plasma: 0 TXD/);
    expect(R.crosschecks.join(" ")).not.toMatch(/PRBC:/);
  });

  it("does not invent an unreadable lactate from the blood bank specimen line", () => {
    expect(R.unreadable.join(" ")).not.toMatch(/Lactate/);
  });
});

describe("lactate edge cases", () => {
  const A = parseDt("01/01/30 20:00");

  it("a neighbouring analyte in the same panel is not read as a lactate", () => {
    const { lactates } = parseLactates("Lactic Acid\n0.5 - 2.0 mmol/L\t1.8\nPotassium\n3.5 - 5.0 mmol/L\t4.1\nSpecimen Collected: 01/01/30 22:00", A);
    expect(lactates.map((l) => l.value)).toEqual(["1.8"]);
  });

  it("a plan note that mentions lactate does not turn the next panel into a lactate", () => {
    const { lactates } = parseLactates("Will trend lactate\nPotassium\n3.5 - 5.0 mmol/L\t4.1\nSpecimen Collected: 01/01/30 22:00", A);
    expect(lactates).toEqual([]);
  });

  it("an inline narrative lactate is surfaced, never auto-timed from a later specimen line", () => {
    const { lactates, unreadable } = parseLactates("Lactate 5.2 mmol/L on arrival\nSpecimen Collected: 01/01/30 21:50", A);
    expect(lactates).toEqual([]);
    expect(unreadable.join(" ")).toMatch(/Lactate 5\.2 written in a note/);
  });

  it("two values under the same column date are not given one shared time", () => {
    const { lactates } = parseLactates("Lactic Acid\nRef Range\t(1/1/30)\t(1/1/30)\n0.5 - 2.0 mmol/L\t1.8\t5.2\nSpecimen Collected: 01/01/30 22:00", A);
    expect(lactates.every((l) => l.time === null)).toBe(true);
    expect(lactates.every((l) => /share this column date/.test(l.flags.join(" ")))).toBe(true);
  });

  it("a row whose tabs were lost is surfaced, not silently halved", () => {
    const { lactates, unreadable } = parseLactates("Lactic Acid\n0.5 - 2.0 mmol/L 1.8 5.2 High\nSpecimen Collected: 01/01/30 22:00", A);
    expect(lactates).toEqual([]);
    expect(unreadable.join(" ")).toMatch(/several numbers and no columns/);
  });

  it("a less-than value keeps its sign and is flagged to check", () => {
    const { lactates } = parseLactates("Lactic Acid\n0.5 - 2.0 mmol/L\t<0.5\nSpecimen Collected: 01/01/30 22:00", A);
    expect(lactates[0].value).toBe("<0.5");
    expect(lactates[0].flags.join(" ")).toMatch(/check it/);
  });
});

describe("sift fixes", () => {
  it("product names: leukoreduced platelets are not red cells", () => {
    expect(productOf("Platelets, leukoreduced")).toBe("Platelets");
    expect(productOf("RBC")).toBe("PRBC");
    expect(productOf("RC,LR")).toBe("PRBC");
    expect(productOf("red cells")).toBe("PRBC");
    expect(productOf("TXA")).toBe("UNKNOWN");
  });

  it("parses 12-hour times with AM/PM", () => {
    expect(parseDt("01/01/30 10:15 PM")!.toISOString().slice(11, 16)).toBe("22:15");
    expect(parseDt("01/01/30 12:05 AM")!.toISOString().slice(11, 16)).toBe("00:05");
    expect(parseDt("01/01/30 2215")!.toISOString().slice(11, 16)).toBe("22:15");
  });

  it("a non-blood New Bag after a Transfuse order does not carry the blood product forward", () => {
    const r = sift("Transfuse Plasma\nOrdered Dose: 1 Units\nNew Bag 01/01/30 2231\nTXA\nOrdered Dose: 1 g\nNew Bag 01/01/30 2300", { arrival: "01/01/30 21:40" });
    const txa = r.bags.find((b) => b.src.includes("2300"))!;
    expect(txa.product).toBe("UNKNOWN");
    expect(txa.flags.join(" ")).toMatch(/not under a Transfuse order/);
  });

  it("teaching a word adds to the built-in term, never replaces it, and survives punctuation", () => {
    const terms = mergeTerms(TERMS, { FAST: "free fluid" });
    expect(terms["FAST"]).toMatch(/E\?FAST/);
    const r = sift("EFAST positive in RUQ\nModerate free fluid in pelvis", {}, { extraTerms: { FAST: "free fluid" } });
    expect(r.linesToRead["FAST"].lines.length).toBe(2);
    const r2 = sift("FAST (neg) exam\nabc", {}, { extraTerms: { FAST: "FAST (neg" } });
    expect(r2.linesToRead["FAST"].lines.length).toBe(1); // a bad regex would skip the field entirely
  });

  it("post-discharge results are flagged and left out of the crosscheck", () => {
    const late = "Lactic Acid\n0.5 - 2.0 mmol/L\t3.0\nSpecimen Collected: 01/09/30 08:00";
    const r = sift(late, { arrival: "01/01/30 21:40", discharge: "01/05/30 12:00" });
    expect(r.lactates[0].window).toBe("after discharge");
    expect(r.lactates[0].flags.join(" ")).toMatch(/after discharge/);
  });
});

// Each eligibility rule is tested on its own with made-up, unrelated values. No real study's set is assembled here.
describe("sift eligibility", () => {
  const run = (rule: Rule, v = {}) => sift("", v, { criteria: [rule] }).eligibility[0];

  it("an include threshold passes or fails from vitals, or is need to find when missing", () => {
    expect(run({ label: "x", kind: "include", test: "shockIndex", min: 0.9 }, { hr: "120", sbp: "90" }).status).toBe("ok");
    expect(run({ label: "x", kind: "include", test: "shockIndex", min: 0.9 }, { hr: "80", sbp: "120" }).status).toBe("fail");
    expect(run({ label: "x", kind: "include", test: "shockIndex", min: 0.9 }, {}).status).toBe("need to find");
  });

  it("an exclude threshold that is met fails, and a non-numeric age is need to find", () => {
    expect(run({ label: "x", kind: "exclude", test: "ageRange", min: 30, max: 50 }, { age: "40" }).status).toBe("fail");
    expect(run({ label: "x", kind: "exclude", test: "ageRange", min: 30, max: 50 }, { age: "70" }).status).toBe("ok");
    expect(run({ label: "x", kind: "exclude", test: "ageRange", min: 30, max: 50 }, { age: "40 y" }).status).toBe("need to find");
  });

  it("an exclusion with nothing pasted is need to find, never auto-cleared", () => {
    const e = sift("nothing relevant", {}, { criteria: [{ label: "x", kind: "exclude", test: "termPresent", term: "Smoking" }] }).eligibility[0];
    expect(e.status).toBe("need to find");
    expect(e.detail).toMatch(/read the H&P/);
  });

  it("a term with no configured pattern says not searched, not none found", () => {
    const e = sift("abc", {}, { criteria: [{ label: "x", kind: "include", test: "termPresent", term: "Nonexistent field" }] }).eligibility[0];
    expect(e.detail).toMatch(/not searched/);
  });
});

describe("impossible dates", () => {
  it("are unreadable, not rolled over to another day", () => {
    for (const bad of ["02/31/30 10:00", "13/01/30 10:00", "01/01/30 25:00", "01/01/30 10:75"]) expect(parseDt(bad)).toBeNull();
    expect(parseDt("02/28/30 23:59")).not.toBeNull();
  });
});
