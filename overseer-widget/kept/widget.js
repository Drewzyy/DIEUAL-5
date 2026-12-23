// OVERSEER: current mission, chart pace to each deadline, and today's checklist.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o, hidden: undefined })),
    quiet: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o, hidden: undefined })),
    round: (icon, label, action, args, o) => Button({ action, args, hidden: o?.hidden }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o, hidden: undefined })),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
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

// The plan. Charts left as of Dec 23, 2026, as the user reported them.
const STUDIES = [{ key: "c", name: "COBTT", total: 200, due: dayAt(2026, 12, 31) }, { key: "p", name: "PEG", total: 70, due: dayAt(2027, 1, 5) }];
const OFF = [dayAt(2026, 12, 24), dayAt(2026, 12, 25)];   // family holidays
const MCAT = dayAt(2027, 3, 12);
const TASKS = [["wake", "Up, no snooze, light", "8:00"], ["food", "Protein breakfast", "8:15"], ["anki", "Anki due cards", "8:45"], ["fl2", "Finish FL2 review", "9:30"], ["uworld", "15 Q, review, 15 Q, review", "9:30"], ["cars", "10 CARS and review", "12:00"], ["charts", "Chart target", "1:15"], ["gym", "Gym", "5:15"], ["sleep", "In bed by 11:30", "11:30"]];

const P = (light, dark) => ({ light, dark }), LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const S = system({ ground: P("#FEC4BE", "#431614"), well: P("#FFABA3", "#572220"), ink: P("#371210", "#FFEDEB"), gray: P("#371210BF", "#FFEDEBB8"), accent: P("#8A0314", "#FFB0A9"), muted: P("#371210B8", "#FFEDEB9E") });
const { t, second, main, quiet, round, hero, box } = S;

const today = ctx => dayOf(ctx.now, ctx.timeZone);
const GREEN = P("#1E7B34", "#5CC06A");
const tasksOn = d => TASKS.filter(x => x[0] !== "fl2" || d <= dayAt(2026, 12, 31));
const allDone = (ctx, d) => { const t = (ctx.state.log[d] ?? { t: [] }).t; return tasksOn(d).every(x => t.includes(x[0])); };
const streak = (markOf, today) => { if (markOf(today) === false) return 0; let n = 0; for (let day = markOf(today) ? today : today - 1; markOf(day) && n < 3660; day--) n++; return n; };
const streakOf = ctx => { const d = today(ctx); return streak(x => allDone(ctx, x) || (x === d ? undefined : false), d); };
function mood(ctx) {
  const d = today(ctx), tasks = tasksOn(d), done = (ctx.state.log[d] ?? { t: [] }).t.filter(id => tasks.some(x => x[0] === id)).length, hour = new Date(ctx.now).getHours();
  if (done === tasks.length) return ["smiley", "Happy, all done"];
  if (done / tasks.length >= 0.5) return ["smiley", "Happy, on track"];
  if (done > 0 || hour < 12) return ["smiley-meh", "Waiting on you"];
  return ["smiley-sad", "Sad, nothing done yet"];
}
const tasksFor = ctx => tasksOn(today(ctx));
const doneOf = (ctx, key) => Object.values(ctx.state.log).reduce((a, d) => a + (d[key] ?? 0), 0);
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
const canUndo = ctx => STUDIES.some(x => (dayLog(ctx, today(ctx))[x.key] ?? 0) > 0);

const bar = (frac, w) => ZStack({ align: "leading", width: w, height: 10 }, Capsule({ fill: { color: S.ink, opacity: 0.18 }, width: w, height: 10 }), Capsule({ fill: S.accent, width: Math.max(10, frac * w), height: 10, hidden: frac <= 0 }));
const heroOf = (m, font, short) => m ? hero(short ? m.name + " charts" : m.name + " charts left", short ? m.left + " left" : count(m.left, "chart"), font, { minScale: 0.8 }) : hero("Research", short ? "Done" : "All done", font);
const subOf = (ctx, m) => m ? m.line : "MCAT in " + count(mcatDays(ctx), "day");
const plus = (ctx, m, o = {}) => main("Add 1 chart", "add", { n: 1 }, { icon: "plus", hidden: !m, maxWidth: "infinity", ...o });
const undo = (ctx, o = {}) => quiet("Undo", "add", { n: -1 }, { icon: "arrow-bend-up-left", hidden: !canUndo(ctx), ...o });

function row(ctx, [id, name, meta], h, m) {
  const on = dayLog(ctx, today(ctx)).t.includes(id);
  const label = id === "charts" ? (m ? count(m.pace, "chart") + " for " + m.name : "Chart target") : name;
  return Button({ action: "toggle", args: { id } }, HStack({ spacing: 10, height: h, maxWidth: "infinity" },
    Icon(on ? "check-square" : "square", { font: 20, style: on ? "fill" : "regular", color: on ? GREEN : S.gray, label: (on ? "Done, " : "Not done, ") + label }),
    t(label, 15, "semibold", { color: on ? S.muted : S.ink, ...LEFT }), second(meta, 15, { fixedSize: true, monospacedDigit: true })));
}
function checklist(ctx, m, listH) {
  const tasks = tasksFor(ctx), n = Math.max(1, Math.min(tasks.length, Math.floor((listH - 40) / 40))), h = (listH - 40) / n;
  const doneN = dayLog(ctx, today(ctx)).t.filter(id => tasks.some(x => x[0] === id)).length;
  return List({ id: "today", spacing: 0 }, Header({ height: 40 }, t(doneN === tasks.length ? "All done today" : count(tasks.length - doneN, "task") + " left today", 17, "semibold", { minScale: 0.8, frameAlign: "topLeading", maxWidth: "infinity" })), tasks.map(x => row(ctx, x, h, m)));
}
function top(ctx, m, w) {
  const [face, how] = mood(ctx), n = streakOf(ctx);
  return VStack({ align: "leading", spacing: 12, width: w },
    HStack({ align: "top", spacing: 8 }, heroOf(m, 34), Spacer({ minLength: 0 }), Icon(face, { font: 44, style: "duotone", color: S.ink, fill: face === "smiley-sad" ? P("#9AA3AD", "#6B7480") : P("#FFD43B", "#E8B500"), label: how, frameAlign: "topTrailing" })),
    HStack({ spacing: 8 }, second(m ? (m.off ? "Family day" : m.pace + " a day, " + count(m.work, "day") + " left") : "MCAT in " + count(mcatDays(ctx), "day"), 15, LEFT),
      t(n ? count(n, "day") + " streak" : "No streak yet", 15, "semibold", { fixedSize: true })),
    bar(m ? m.frac : 1, w),
    HStack({ spacing: 8 }, plus(ctx, m), undo(ctx, { height: 40 })));
}

widget = {
  layout: 2,
  initialState: { log: {} }, refreshMinutes: 720,
  timeline(ctx) { const noons = Array.from({ length: 3 }, (_, i) => { const d = new Date(ctx.now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, 12).getTime() + 1000, state: {} }; }).filter(e => e.at > ctx.now); return [...midnights(ctx.now), ...noons].sort((a, b) => a.at - b.at); },
  actions: {
    add(ctx, a) { add(ctx, a?.n ?? 1); },
    toggle(ctx, a) { const d = today(ctx), e = { t: [], ...dayLog(ctx, d) }; e.t = e.t.includes(a.id) ? e.t.filter(x => x !== a.id) : [...e.t, a.id]; ctx.state.log = { ...ctx.state.log, [d]: e }; },
  },
  leftOut: { small: ["toggle"], medium: ["toggle"] },
  render(ctx) {
    const f = ctx.family, m = mission(ctx), root = { ...S.root, align: "leading", spacing: 0 }, w = ctx.width - 40;
    if (f === "small") return VStack(root, heroOf(m, 34, true), Text(subOf(ctx, m), { font: 13, color: S.gray, lineLimit: 1, padding: { top: 4 } }), Spacer({ minLength: 4 }),
      m ? HStack({ spacing: 8, margin: { horizontal: -4, bottom: -4 } }, main("Add 1", "add", { n: 1 }, { height: 36, maxWidth: "infinity" }), round("arrow-bend-up-left", "Undo", "add", { n: -1 }, { hidden: !canUndo(ctx) }))
        : HStack({ spacing: 8, margin: { horizontal: -4, bottom: -4 } }, quiet("Undo", "add", { n: -1 }, { icon: "arrow-bend-up-left", height: 36, hidden: !canUndo(ctx) })));
    if (f === "medium") return VStack(root,
      HStack({ align: "top", spacing: 8 }, heroOf(m, 34), Spacer({ minLength: 0 }), VStack({ align: "trailing", spacing: 6 },
        t(m ? count(m.pace, "chart") + " a day" : "MCAT", 17, "semibold"), second(m ? (m.off ? "Family day" : count(m.work, "work day") + " left") : "in " + count(mcatDays(ctx), "day"), 15))),
      Spacer({ minLength: 8 }), bar(m ? m.frac : 1, w), Spacer({ minLength: 10 }),
      HStack({ spacing: 8, margin: { horizontal: -4, bottom: -4 } }, plus(ctx, m, { height: 36 }), undo(ctx, { height: 36 })));
    if (f === "extraWide") { const cw = (w - 32) / 2;
      return HStack({ ...root, align: "top", spacing: 32 }, VStack({ align: "leading", spacing: 16, width: cw }, top(ctx, m, cw), deadlines(ctx, cw)), VStack({ width: cw, maxHeight: "infinity" }, checklist(ctx, m, ctx.height - 40))); }
    const head = top(ctx, m, w);
    if (f === "large") return VStack(root, head, Spacer({ minLength: 16, maxHeight: 16 }), checklist(ctx, m, ctx.height - 40 - 165 - 16));
    return VStack(root, head, Spacer({ minLength: 16, maxHeight: 16 }), checklist(ctx, m, ctx.height - 40 - 165 - 32 - 138), Spacer({ minLength: 16, maxHeight: 16 }), deadlines(ctx, w));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const m = mission(ctx); return m ? Gauge({ value: m.total - m.left, max: m.total, valueLabel: String(m.left), label: m.name, style: "circularCapacity" }) : VStack({ spacing: 0 }, Text("MCAT", { font: 13 }), Text(String(mcatDays(ctx)), { font: 17, weight: "bold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const m = mission(ctx); return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      Text(m ? m.name + " charts" : "Research done", { font: 15, weight: "semibold", lineLimit: 1 }), Text(m ? m.left + " left, " + m.pace + " a day" : "MCAT in " + count(mcatDays(ctx), "day"), { font: 15, lineLimit: 1, minScale: 0.6 }),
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
