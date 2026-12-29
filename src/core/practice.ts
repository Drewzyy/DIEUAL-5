// Made-up patients for practicing the review loop. Nothing here comes from a real chart.
import { parseDictionary } from "./redcap";
import { validateValue } from "./validate";

export const PRACTICE = "Practice (made-up patients)";
const DICT = `"Variable / Field Name","Form Name","Section Header","Field Type","Field Label","Choices, Calculations, OR Slider Labels","Field Note","Text Validation Type OR Show Slider Number","Text Validation Min","Text Validation Max",Identifier?,"Branching Logic (Show field only if...)","Required Field?"
surgery_date,practice_form,,text,Surgery,,,date_mdy,,,,,y
approach,practice_form,,radio,Approach,"1, Open | 2, Laparoscopic",,,,,,,y
blood_loss,practice_form,,text,Blood loss,,,integer,,,,,y
drain,practice_form,,yesno,Drain,,,,,,,,y
creatinine,practice_form,,text,Creatinine,,,number,,,,,y
weight_kg,practice_form,,text,Weight,,,number,,,,,y`;
export const practiceDict = () => parseDictionary(DICT);

export interface PracticeCase { id: string; chart: string; answers: Record<string, string>; lesson: string } // "" = not in the chart
export const CASES: PracticeCase[] = [
  { id: "practice-1",
    chart: "OPERATIVE NOTE (made up)\nSurgery 03/04/2031\nApproach: Laparoscopic\nEstimated blood loss 150 mL\nDrain: no drain left in place\nLABS\nCreatinine 0.9\nVITALS\nWeight 71.5 kg",
    answers: { surgery_date: "03/04/2031", approach: "2", blood_loss: "150", drain: "0", creatinine: "0.9", weight_kg: "71.5" },
    lesson: "Everything is in the chart once. Pick a field, check the line it came from, click Use." },
  { id: "practice-2",
    chart: "OPERATIVE NOTE (made up)\nSurgery 07/19/2031\nApproach: Open\nEstimated blood loss 450 mL\nDrain placed in the pelvis\nLABS\nCreatinine 1.8\nCORRECTION: typed wrong above, Creatinine 1.3 is right",
    answers: { surgery_date: "07/19/2031", approach: "1", blood_loss: "450", drain: "1", creatinine: "1.3", weight_kg: "" },
    lesson: "One lab was corrected later, and one field isn't in the chart at all. Mark that one not found." },
];

/** Which fields don't match the answer key yet. Unverified never counts as right. */
export function gradePractice(c: PracticeCase, entries: Record<string, { state: string; value: string }>): { right: number; total: number; wrong: string[]; empty: string[] } {
  const fields = practiceDict().fields;
  // The app rewrites values into REDCap format when you click Use, so compare both sides in that format.
  const norm = (k: string, v: string) => { const f = fields.find((x) => x.variable === k); return (f && validateValue(f, v.trim()).value) ?? v.trim(); };
  const wrong: string[] = [], empty: string[] = []; let right = 0;
  for (const [k, want] of Object.entries(c.answers)) {
    const e = entries[k];
    if (!e?.state) empty.push(k);
    else if (want === "" ? e.state === "NOT_FOUND" : e.state === "POPULATED" && norm(k, e.value) === norm(k, want)) right++;
    else wrong.push(k);
  }
  return { right, total: Object.keys(c.answers).length, wrong, empty };
}
