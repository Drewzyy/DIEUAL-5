import { describe, it, expect } from "vitest";
import { newRecording, addStep, stopRecording, saveRecording, durationSec, summarize } from "./recorder";

const clock = (...iso: string[]) => { let i = 0; return () => iso[Math.min(i++, iso.length - 1)]; };

describe("recorder", () => {
  it("starts empty with the study and record, defaulting a missing record", () => {
    const r = newRecording("MYSTUDY", "", () => "2030-01-01T00:00:00.000Z");
    expect(r.steps).toEqual([]);
    expect(r.study).toBe("MYSTUDY");
    expect(r.record).toBe("(no record open)");
    expect(r.stoppedAt).toBeUndefined();
  });

  it("appends steps immutably in order", () => {
    const c = clock("2030-01-01T00:00:01.000Z", "2030-01-01T00:00:02.000Z");
    const r0 = newRecording("S", "101", () => "2030-01-01T00:00:00.000Z");
    const r1 = addStep(r0, "scan", "Read 40 lines", c);
    const r2 = addStep(r1, "field", "Confirmed lactate", c);
    expect(r0.steps).toEqual([]); // original untouched
    expect(r2.steps.map((s) => s.what)).toEqual(["Read 40 lines", "Confirmed lactate"]);
    expect(r2.steps.map((s) => s.kind)).toEqual(["scan", "field"]);
  });

  it("caps the step list so a long session stays bounded", () => {
    let r = newRecording("S", "1");
    for (let i = 0; i < 1100; i++) r = addStep(r, "k", `step ${i}`);
    expect(r.steps.length).toBe(1000);
    expect(r.steps[r.steps.length - 1].what).toBe("step 1099");
  });

  it("stops once and keeps the first stop time", () => {
    const r = stopRecording(newRecording("S", "1", () => "2030-01-01T00:00:00.000Z"), () => "2030-01-01T00:05:00.000Z");
    expect(r.stoppedAt).toBe("2030-01-01T00:05:00.000Z");
    const again = stopRecording(r, () => "2030-01-01T00:09:00.000Z");
    expect(again.stoppedAt).toBe("2030-01-01T00:05:00.000Z");
  });

  it("saveRecording stops the recording, appends it, and caps the saved list", () => {
    const existing = Array.from({ length: 50 }, (_, i) => newRecording("S", `old${i}`));
    const fresh = newRecording("S", "new", () => "2030-01-01T00:00:00.000Z");
    const saved = saveRecording(existing, fresh, 50, () => "2030-01-01T00:01:00.000Z");
    expect(saved.length).toBe(50); // capped: oldest dropped
    expect(saved[0].record).toBe("old1"); // old0 fell off
    const last = saved[saved.length - 1];
    expect(last.record).toBe("new");
    expect(last.stoppedAt).toBe("2030-01-01T00:01:00.000Z"); // stopped on save
    expect(fresh.stoppedAt).toBeUndefined(); // input untouched
    expect(saveRecording(undefined, fresh).length).toBe(1); // handles no prior list
  });

  it("reports duration and a readable summary", () => {
    const r = stopRecording(addStep(newRecording("S", "1", () => "2030-01-01T00:00:00.000Z"), "k", "x", () => "2030-01-01T00:00:10.000Z"), () => "2030-01-01T00:02:00.000Z");
    expect(durationSec(r)).toBe(120);
    expect(summarize(r)).toBe("1 step, 120s");
  });
});
