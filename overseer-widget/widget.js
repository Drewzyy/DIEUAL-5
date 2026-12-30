// OVERSEER: current mission, chart pace to each deadline, and today's checklist.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o, hidden: undefined })),
    quiet: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, background: well, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o, hidden: undefined })),
    round: (icon, label, action, args, o) => Button({ action, args, hidden: o?.hidden }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o, hidden: undefined })),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { lineGap: 3, padding: 20, ...FULL } }; };
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, locale, options = { month: "short", day: "numeric", year: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const count = (n, one, many = one + "s") => n + " " + (+n === 1 ? one : many);
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

// The plan. Charts left as of Dec 29, 2026, as the user reported them: only charts logged from that day on count.
const COUNT_FROM = dayAt(2026, 12, 29);
const STUDIES = [{ key: "c", name: "COBTT", total: 283, due: dayAt(2026, 12, 31) }, { key: "p", name: "PEG", total: 70, due: dayAt(2027, 1, 12) }];
const OFF = [dayAt(2026, 12, 24), dayAt(2026, 12, 25)];   // family holidays
const MCAT = dayAt(2027, 2, 12);
// [id, name, start as shown, start in minutes after midnight]
const TASKS = [["wake", "Up, no snooze, light", "8:00", 480], ["food", "Protein breakfast", "8:15", 495], ["anki", "Anki due cards", "8:45", 525], ["fl2", "Finish FL2 review", "9:30", 570], ["uworld", "30 Qs in two 15s", "9:30", 570], ["cars", "10 CARS and review", "12:00", 720], ["charts", "Chart target", "1:15", 795], ["gym", "Gym", "5:15", 1035], ["sleep", "In bed by 11:30", "11:30", 1410]];
// From Jan 1, as on the whiteboard: due Anki, 30 questions of each subject in the pair, 10 CARS, then more Anki. The pair rotates by study day.
const PAIRS = [["Physics", "Biochem"], ["Psych", "Soc"], ["Chem", "Bio"]];
const NEW_FROM = dayAt(2027, 1, 1), TAPER = dayAt(2027, 2, 5);
const EXAMS = [[2027, 1, 3], [2027, 1, 17], [2027, 1, 31]].map(x => dayAt(...x));   // the day after each is its review
const studyIndex = d => { let n = 0; for (let x = NEW_FROM; x < d; x++) if (!EXAMS.includes(x) && !EXAMS.includes(x - 1)) n++; return n; };
const START = [["wake", "Up, no snooze, light", "7:30", 450], ["food", "Protein breakfast", "8:00", 480]], END = [["gym", "Gym", "5:15", 1035], ["sleep", "In bed by 11:30", "11:30", 1410]];
const OWN = [["content", "30 min of content", "8:30", 1230], ["projects", "Claude and projects", "9:00", 1260]], PEG_DUE = dayAt(2027, 1, 12);
function planOn(d) {
  if (d < NEW_FROM) return TASKS.filter(x => x[0] !== "fl2" || d <= dayAt(2026, 12, 31));
  if (d === MCAT) return [["exam", "MCAT exam day", "8:00", 480]];
  if (EXAMS.includes(d)) return [...START, ["exam", "FL" + (3 + EXAMS.indexOf(d)) + " full-length exam", "9:00", 540], END[1]];
  if (EXAMS.includes(d - 1)) return [...START, ["review", "FL" + (3 + EXAMS.indexOf(d - 1)) + " review", "9:00", 540], END[0], ...OWN, END[1]];
  if (d >= TAPER) return [...START, ["anki", "Anki due cards", "8:30", 510], ["light", "Light review only", "9:30", 570], ...END];
  const [a, b] = PAIRS[studyIndex(d) % 3];
  return [...START, ["anki", "Anki due cards", "8:30", 510], ["q1", "30 " + a + " and review", "9:30", 570], ["q2", "30 " + b + " and review", "12:00", 720], ["cars", "10 CARS and review", "2:00", 840], ...(d <= PEG_DUE ? [["charts", "Chart target", "3:15", 915]] : [["research", "Research", "3:15", 915], ["edit", "Editing hour", "4:15", 975]]), END[0], ["anki2", "More Anki", "7:30", 1170], ...OWN, END[1]];
}
const clock = min => { const h = Math.floor(min / 60), m = min % 60; return (h % 12 || 12) + ":" + String(m).padStart(2, "0"); };
const minuteOf = ctx => { const d = new Date(ctx.now); return d.getHours() * 60 + d.getMinutes(); };
// When the task should end: the next later start in the plan.
const endOf = (ctx, x) => tasksFor(ctx).find(y => y[3] > x[3])?.[3] ?? 1440;
// A late start shifts the whole day: minutes added to each start, kept per day.
const shiftOf = ctx => (ctx.state.log[today(ctx)] ?? {}).s ?? 0;
const startOf = (ctx, x) => x[3] + shiftOf(ctx), endAt = (ctx, x) => endOf(ctx, x) + shiftOf(ctx);
const msAt = (ctx, min) => { const d = new Date(ctx.now); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min).getTime(); };
const isOff = ctx => OFF.includes(today(ctx));
const dueNow = ctx => { const n = minuteOf(ctx), list = tasksFor(ctx); return [...list].reverse().find(x => startOf(ctx, x) <= n) ?? list[0]; };
// "on" (in its time), "early", or "late" (its time is over: move on)
const statusOf = (ctx, x) => { const n = minuteOf(ctx); return isOff(ctx) ? "off" : n < startOf(ctx, x) ? "early" : n < endAt(ctx, x) ? "on" : "late"; };

const P = (light, dark) => ({ light, dark }), LEFT = { maxWidth: "infinity", frameAlign: "leading" };
// Black and white over the night skyline photo.
const BG = "https://images.pexels.com/photos/14185604/pexels-photo-14185604.jpeg";
const S = system({ ground: P("#0E0E10", "#0E0E10"), well: P("#000000A6", "#000000A6"), ink: P("#FFFFFF", "#FFFFFF"), gray: P("#FFFFFFC7", "#FFFFFFC7"), accent: P("#FFFFFF", "#FFFFFF"), muted: P("#FFFFFFA6", "#FFFFFFA6") });
const { t, second, main, quiet, round, hero, box } = S;

const today = ctx => dayOf(ctx.now, ctx.timeZone);
const GREEN = P("#5CC06A", "#5CC06A");
const tasksOn = d => planOn(d);
const allDone = (ctx, d) => { const t = (ctx.state.log[d] ?? { t: [] }).t; return tasksOn(d).every(x => t.includes(x[0])); };
const streak = (markOf, today) => { if (markOf(today) === false) return 0; let n = 0; for (let day = markOf(today) ? today : today - 1; markOf(day) && n < 3660; day--) n++; return n; };
// Family days neither count nor break the streak.
const streakOf = ctx => { const d = today(ctx); let n = 0; for (let x = allDone(ctx, d) || OFF.includes(d) ? d : d - 1, k = 0; k < 400; x--, k++) { if (OFF.includes(x)) continue; if (!allDone(ctx, x)) break; n++; } return n; };
function mood(ctx) {
  if (isOff(ctx)) return ["smiley", "Happy, family day"];
  const d = today(ctx), tasks = tasksOn(d), done = (ctx.state.log[d] ?? { t: [] }).t.filter(id => tasks.some(x => x[0] === id)).length, hour = new Date(ctx.now).getHours();
  if (done === tasks.length) return ["smiley", "Happy, all done"];
  if (done / tasks.length >= 0.5) return ["smiley", "Happy, on track"];
  const cur = tasks.find(x => !(ctx.state.log[d] ?? { t: [] }).t.includes(x[0]));
  if (cur && statusOf(ctx, cur) === "late") return ["smiley-sad", "Sad, behind schedule"];
  if (done > 0 || hour < 12) return ["smiley-meh", "Waiting on you"];
  return ["smiley-sad", "Sad, nothing done yet"];
}
const tasksFor = ctx => tasksOn(today(ctx));
const doneOf = (ctx, key) => Object.entries(ctx.state.log).reduce((a, [day, d]) => a + (+day >= COUNT_FROM ? d[key] ?? 0 : 0), 0);
const dayLog = (ctx, d) => ctx.state.log[d] ?? { t: [] };
function mission(ctx) {
  const d = today(ctx);
  for (const s of STUDIES) {
    const left = Math.max(0, s.total - doneOf(ctx, s.key));
    if (!left) continue;
    let work = 0; for (let x = d; x <= s.due; x++) if (!OFF.includes(x)) work++;
    const pace = work ? Math.ceil(left / work) : left, off = OFF.includes(d);
    const line = d > s.due ? "Past due " + sayDay(s.due, ctx.locale, { month: "short", day: "numeric" }) : off ? "Family day" : count(pace, "chart") + " a day";
    return { ...s, left, work, pace, off, line, frac: 1 - left / s.total, today: dayLog(ctx, d)[s.key] ?? 0 };
  }
  return null;
}
const mcatDays = ctx => MCAT - today(ctx);

function add(ctx, n) {
  const d = today(ctx), m = mission(ctx);
  const s = n > 0 ? m : [...STUDIES].reverse().find(x => (dayLog(ctx, d)[x.key] ?? 0) > 0);
  if (!s) return;
  const e = { t: [], ...dayLog(ctx, d) };
  e[s.key] = Math.max(0, (e[s.key] ?? 0) + n);
  ctx.state.log = { ...ctx.state.log, [d]: e };
}

const bar = (frac, w) => ZStack({ align: "leading", width: w, height: 10 }, Capsule({ fill: { color: S.ink, opacity: 0.18 }, width: w, height: 10 }), Capsule({ fill: S.accent, width: Math.max(10, frac * w), height: 10, hidden: frac <= 0 }));
const heroOf = (m, font, short) => m ? hero(short ? m.name + " charts" : m.name + " charts left", short ? m.left + " left" : count(m.left, "chart"), font, { minScale: 0.8 }) : hero("Research", short ? "Done" : "All done", font);
const subOf = (ctx, m) => m ? m.line : "MCAT in " + count(mcatDays(ctx), "day");
const nameOf = (x, m) => x[0] === "charts" ? (m ? count(m.pace, "chart") + " for " + m.name : "Chart target") : x[1];
function plan(ctx) { const done = dayLog(ctx, today(ctx)).t, open = tasksFor(ctx).filter(x => !done.includes(x[0])); return [open[0], open.slice(1)]; }
const chartsNow = (ctx, m) => !!m && plan(ctx)[0]?.[0] === "charts";
const canUndo = ctx => { const m = mission(ctx), e = dayLog(ctx, today(ctx)); return (chartsNow(ctx, m) && (e[m.key] ?? 0) > 0) || e.t.length > 0; };
function undoIt(ctx) {
  const d = today(ctx), m = mission(ctx);
  if (chartsNow(ctx, m) && (dayLog(ctx, d)[m.key] ?? 0) > 0) return add(ctx, -1);
  const e = { t: [], ...dayLog(ctx, d) }; e.t = e.t.slice(0, -1); ctx.state.log = { ...ctx.state.log, [d]: e };
}
const undoRound = ctx => round("arrow-bend-up-left", "Undo", "undo", {}, { hidden: !canUndo(ctx) });
// The block at the top: what to do right now, and its buttons.
function now(ctx, m, small) {
  const [cur, rest] = plan(ctx), charts = cur?.[0] === "charts" && !!m;
  const st = cur ? statusOf(ctx, cur) : "", should = dueNow(ctx);
  const label = !cur ? "Today" : st === "off" ? "Family day, optional" : st === "late" ? (small ? "Move on" : "Time's up, move on") : st === "early" ? "Ahead, keep going" : "Until " + clock(endAt(ctx, cur));
  const timer = () => Text({ date: msAt(ctx, endAt(ctx, cur)), style: "timer", font: 15, color: S.gray, monospacedDigit: true, fixedSize: true });
  const lab = s2 => st === "on" ? HStack({ spacing: 0 }, small ? null : t(s2 + ", ", 15, "regular", { color: S.gray, fixedSize: true }), timer(), small ? t(" left", 15, "regular", { color: S.gray, fixedSize: true }) : t(" left", 15, "regular", { color: S.gray, fixedSize: true }), Spacer({ minLength: 0 }))
    : t(s2, 15, st === "late" ? "semibold" : "regular", { color: st === "late" ? S.accent : S.gray, minScale: 0.8 });
  const head = !cur ? hero("Today", "All done", small ? 28 : 34, { height: small ? 34 : 41 })
    : charts ? VStack({ align: "leading", spacing: 2 }, lab(st === "on" ? label : small ? m.name + ", " + (st === "late" ? "move on" : st === "early" ? "ahead" : "optional") : m.name + ", " + label.toLowerCase()), t(small ? m.left + " left" : count(m.left, "chart") + " left", small ? 28 : 34, "bold", { minScale: 0.8, height: small ? 34 : 41, accentable: true, contentTransition: "numericText" }))
    : small ? VStack({ align: "leading", spacing: 6 }, lab(label), t(nameOf(cur, m), 15, "bold", { lineLimit: 2, accentable: true }))
    : VStack({ align: "leading", spacing: 2 }, lab(label), t(nameOf(cur, m), 28, "bold", { minScale: 0.7, height: 41, accentable: true }));
  const behind = cur && st === "late" && should && should[0] !== cur[0];
  const goal = charts ? (m.work ? Math.ceil((m.left + m.today) / m.work) : m.left + m.today) : 0;
  const sub = small ? (charts ? m.today + " of " + goal + " today" : count(rest.length, "task") + " after") : behind ? "Due now: " + nameOf(should, m) : charts ? m.today + " of " + goal + " today, " + count(m.work, "day") + " left" : rest[0] ? "Next: " + nameOf(rest[0], m) : cur ? "Last task today" : "MCAT in " + count(mcatDays(ctx), "day");
  const buttons = h => { return HStack({ spacing: 8 }, charts ? main(small || st === "late" ? "Add 1" : "Add 1 chart", "add", { n: 1 }, { height: h, maxWidth: "infinity" })
      : cur ? main("Done", "toggle", { id: cur[0] }, { icon: small ? undefined : "check", height: h, maxWidth: "infinity" }) : HStack({ height: h, maxWidth: "infinity" }, t("Day complete", 15, "semibold", { color: GREEN })),
    small || !charts ? null : quiet("Done", "finishCharts", {}, { height: h, width: 76 }), small || st !== "late" ? null : round("clock-clockwise", "Shift the plan to start now", "shift", {}), undoRound(ctx)); };
  const tasks = tasksFor(ctx), frac = charts ? m.frac : (tasks.length - rest.length - (cur ? 1 : 0)) / tasks.length;
  return { head, sub, buttons, frac, rest };
}

function row(ctx, [id, name, meta, min], h, m) {
  meta = clock(min + shiftOf(ctx));
  const on = dayLog(ctx, today(ctx)).t.includes(id);
  const label = nameOf([id, name], m);
  return Button({ action: "toggle", args: { id, row: 1 } }, HStack({ spacing: 10, height: h, maxWidth: "infinity" },
    Icon(on ? "check-square" : "square", { font: 20, style: on ? "fill" : "regular", color: on ? GREEN : S.gray, label: (on ? "Done, " : "Not done, ") + label }),
    t(label, 15, "semibold", { color: on ? S.muted : S.ink, ...LEFT }), second(meta, 15, { fixedSize: true, monospacedDigit: true })));
}
function checklist(ctx, m, listH) {
  const [cur, rest] = plan(ctx), n = Math.max(1, Math.min(Math.max(rest.length, 1), Math.floor((listH - 40) / 40))), h = (listH - 40) / n;
  if (!rest.length) return VStack({ maxWidth: "infinity", height: listH, align: "leading", spacing: 0 }, t(cur ? "Nothing after this" : "Day complete", 17, "semibold", { height: 40, frameAlign: "topLeading", ...LEFT }), Spacer({ minLength: 0 }));
  return List({ id: "today", spacing: 0 }, Header({ height: 40 }, t(count(rest.length, "task") + " after this", 17, "semibold", { minScale: 0.8, frameAlign: "topLeading", maxWidth: "infinity" })), rest.map(x => row(ctx, x, h, m)));
}
function top(ctx, m, w) {
  const [face, how] = mood(ctx), n = streakOf(ctx), x = now(ctx, m);
  return VStack({ align: "leading", spacing: 12, width: w },
    HStack({ align: "top", spacing: 8, height: 61 }, x.head, Spacer({ minLength: 0 }), Icon(face, { font: 44, style: "duotone", color: S.ink, fill: face === "smiley-sad" ? P("#9AA3AD", "#6B7480") : P("#FFD43B", "#E8B500"), label: how, frameAlign: "topTrailing" })),
    HStack({ spacing: 8, height: 18 }, second(x.sub, 15, { ...LEFT, minScale: 0.75 }), t(n ? count(n, "day") + " streak" : "No streak yet", 15, "semibold", { fixedSize: true })),
    bar(x.frac, w), x.buttons(40));
}

widget = {
  layout: 2,
  initialState: { log: {} }, refreshMinutes: 360,
  timeline(ctx) { const d0 = new Date(ctx.now), starts = [];
    for (let i = 0; i < 2; i++) for (const min of [...new Set(tasksOn(today(ctx) + i).map(x => x[3] + (i ? 0 : shiftOf(ctx))).concat(720))]) { const at = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i, Math.floor(min / 60), min % 60).getTime() + 1000; if (at > ctx.now) starts.push({ at, state: {} }); }
    return [...midnights(ctx.now), ...starts].sort((a, b) => a.at - b.at).filter((e, i, a) => !i || e.at !== a[i - 1].at); },
  actions: {
    add(ctx, a) { add(ctx, a?.n ?? 1); },
    undo(ctx) { undoIt(ctx); },
    shift(ctx) { const cur = plan(ctx)[0], d = today(ctx); if (!cur) return; ctx.state.log = { ...ctx.state.log, [d]: { t: [], ...dayLog(ctx, d), s: Math.max(0, minuteOf(ctx) - cur[3]) } }; },
    finishCharts(ctx) { widget.actions.toggle(ctx, { id: "charts" }); },
    toggle(ctx, a) { if (!a?.id || a.id === "none") return; const d = today(ctx), e = { t: [], ...dayLog(ctx, d) }; e.t = e.t.includes(a.id) ? e.t.filter(x => x !== a.id) : [...e.t, a.id]; ctx.state.log = { ...ctx.state.log, [d]: e }; },
  },
  render(ctx) {
    return ZStack({ align: "topLeading", fullBleed: true, containerBackground: { linear: [S.ground, S.ground] }, tint: S.accent, color: S.ink },
      Image(BG, { mode: "fill", width: ctx.width, height: ctx.height, label: "Night city skyline" }),
      Rectangle({ fill: { color: "#000000", opacity: 0.5 }, width: ctx.width, height: ctx.height }),
      widget.face(ctx));
  },
  face(ctx) {
    const f = ctx.family, m = mission(ctx), root = { ...S.root, align: "leading", spacing: 0 }, w = ctx.width - 40;
    if (f === "small") { const x = now(ctx, m, true);
      return VStack(root, x.head, Text(x.sub, { font: 13, color: S.gray, lineLimit: 1, padding: { top: 4 } }), Spacer({ minLength: 4 }), HStack({ margin: { horizontal: -4, bottom: -4 } }, x.buttons(36))); }
    if (f === "medium") { const x = now(ctx, m), [face, how] = mood(ctx);
      return VStack(root, HStack({ align: "top", spacing: 8 }, x.head, Spacer({ minLength: 0 }), Icon(face, { font: 40, style: "duotone", color: S.ink, fill: face === "smiley-sad" ? P("#9AA3AD", "#6B7480") : P("#FFD43B", "#E8B500"), label: how })),
        Spacer({ minLength: 4 }), HStack({ spacing: 12, height: 18 }, bar(x.frac, w - 122), t(streakOf(ctx) ? count(streakOf(ctx), "day") + " streak" : "No streak yet", 15, "semibold", { width: 110, textAlign: "trailing", frameAlign: "trailing" })), Spacer({ minLength: 6 }), HStack({ margin: { horizontal: -4, bottom: -4 } }, x.buttons(36))); }
    if (f === "extraWide") { const cw = (w - 32) / 2;
      return HStack({ ...root, align: "top", spacing: 32 }, VStack({ align: "leading", spacing: 14, width: cw }, top(ctx, m, cw), deadlines(ctx, cw)), VStack({ width: cw, maxHeight: "infinity" }, checklist(ctx, m, ctx.height - 40))); }
    const head = top(ctx, m, w);
    if (f === "large") return VStack(root, head, Spacer({ minLength: 16, maxHeight: 16 }), checklist(ctx, m, ctx.height - 40 - 165 - 16));
    return VStack(root, head, Spacer({ minLength: 16, maxHeight: 16 }), checklist(ctx, m, ctx.height - 40 - 165 - 32 - 138), Spacer({ minLength: 16, maxHeight: 16 }), deadlines(ctx, w));
  },
  leftOut: { small: ["finishCharts", "shift"] },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const m = mission(ctx); return m ? Gauge({ value: m.total - m.left, max: m.total, valueLabel: String(m.left), label: m.name, style: "circularCapacity" }) : VStack({ spacing: 0 }, Text("MCAT", { font: 13 }), Text(String(mcatDays(ctx)), { font: 17, weight: "bold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const m = mission(ctx), cur = plan(ctx)[0]; return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      Text(cur ? "Now: " + nameOf(cur, m) : "All done today", { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6 }), Text(m ? m.left + " left, " + m.pace + " a day" : "MCAT in " + count(mcatDays(ctx), "day"), { font: 15, lineLimit: 1, minScale: 0.6 }),
      Progress({ value: m ? m.total - m.left : 1, total: m ? m.total : 1 })); },
    inline: ctx => { const m = mission(ctx); return Text(m ? m.name + " " + m.left + " left" : "MCAT in " + count(mcatDays(ctx), "day")); },
  },
  control: ctx => { const m = mission(ctx); return { title: "Add 1 chart", value: m ? m.left + " left" : "All done", icon: "plus", action: "add", args: { n: 1 } }; },
};
function deadlines(ctx, w) {
  const d = today(ctx), r = (name, due, left) => HStack({ spacing: 8, height: 28 }, t(name, 15, "semibold", LEFT), second(left, 13, { fixedSize: true }), t(sayDay(due, ctx.locale, { month: "short", day: "numeric" }), 15, "semibold", { width: 64, textAlign: "trailing", frameAlign: "trailing" }));
  const left = due => due < d ? "over" : due === d ? "today" : "in " + count(due - d, "day");
  return box({ spacing: 4, width: w, cornerRadius: "concentric" }, t("Deadlines", 15, "semibold", { color: S.gray }),
    STUDIES.map(s => r(s.name + " charts", s.due, left(s.due))), r("MCAT test", MCAT, left(MCAT)));
}
