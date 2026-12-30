// In-app move recorder. A recording is a timestamped list of the steps you take through one chart,
// captured from the actions the app can already see (screen reads, field confirmations, auto-fills,
// sends). It is a learning/audit aid, kept in memory and in the local vault only, never sent anywhere.
// It does NOT capture your mouse or keyboard inside Epic; that is a separate native piece.

export interface RecStep { t: string; kind: string; what: string }
export interface Recording { id: string; study: string; record: string; startedAt: string; stoppedAt?: string; steps: RecStep[] }

const nowIso = () => new Date().toISOString();

export function newRecording(study: string, record: string, now: () => string = nowIso): Recording {
  return { id: `rec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`, study, record: record || "(no record open)", startedAt: now(), steps: [] };
}

/** Append a step, immutably. Caps the list so a long session can't grow without bound. */
export function addStep(rec: Recording, kind: string, what: string, now: () => string = nowIso): Recording {
  return { ...rec, steps: [...rec.steps.slice(-999), { t: now(), kind, what }] };
}

export function stopRecording(rec: Recording, now: () => string = nowIso): Recording {
  return rec.stoppedAt ? rec : { ...rec, stoppedAt: now() };
}

/** Stop a recording and append it to the saved list, keeping at most `cap` most-recent recordings.
 *  Pure, so the save never has to run inside a React state updater. */
export function saveRecording(list: Recording[] | undefined, rec: Recording, cap = 50, now: () => string = nowIso): Recording[] {
  return [...(list ?? []).slice(-(cap - 1)), stopRecording(rec, now)];
}

export function durationSec(rec: Recording): number {
  const end = rec.stoppedAt ? Date.parse(rec.stoppedAt) : Date.now();
  return Math.max(0, Math.round((end - Date.parse(rec.startedAt)) / 1000));
}

export function summarize(rec: Recording): string {
  const n = rec.steps.length;
  return `${n} step${n === 1 ? "" : "s"}${rec.stoppedAt ? `, ${durationSec(rec)}s` : ", recording"}`;
}
