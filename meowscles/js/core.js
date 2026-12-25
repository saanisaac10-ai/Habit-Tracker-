// Everything here is plain logic with no page access, so it can be tested with `npm test`.

export const TYPES = [
  { id: 'Home Workout', label: 'Home' },
  { id: 'Cardio', label: 'Cardio' },
  { id: 'Upperbody', label: 'Upper body' },
  { id: 'LowerBody', label: 'Lower body' },
  { id: 'Mixed', label: 'Mixed' },
];
export const typeLabel = (id) => TYPES.find((t) => t.id === id)?.label || String(id || 'Mixed');

export const MOODS = [
  { score: 1, label: 'Meh' },
  { score: 2, label: 'Grumpy' },
  { score: 3, label: 'Focused' },
  { score: 4, label: 'Pumped' },
  { score: 5, label: 'Fierce' },
];
export const mood = (score) => MOODS[Math.min(5, Math.max(1, Math.round(Number(score) || 3))) - 1];

export const DATE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// ---------- dates ----------
export function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
export const daysBetween = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 86400000);
export const weekdayIndex = (iso) => (parseISO(iso).getDay() + 6) % 7; // Monday = 0
export const mondayOf = (iso) => addDays(iso, -weekdayIndex(iso));

// ---------- one day's entry ----------
// Stored exactly as the first version did: workouts, breakDays and skipDays keyed by date.
export function getDay(state, iso) {
  if (state.workouts[iso]) return { kind: 'workout', ...state.workouts[iso] };
  if (state.breakDays[iso]) return { kind: 'break' };
  if (state.skipDays[iso]) return { kind: 'skip' };
  return null;
}
export function setDay(state, iso, entry) {
  delete state.workouts[iso];
  delete state.breakDays[iso];
  delete state.skipDays[iso];
  if (!entry) return;
  if (entry.kind === 'break') state.breakDays[iso] = true;
  else if (entry.kind === 'skip') state.skipDays[iso] = true;
  else {
    const { kind, ...w } = entry;
    state.workouts[iso] = { ...w, date: iso };
  }
}
export const allDates = (state) =>
  [...new Set([...Object.keys(state.workouts), ...Object.keys(state.breakDays), ...Object.keys(state.skipDays)])]
    .filter((d) => DATE.test(d))
    .sort();

export function cleanState(raw) {
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const s = obj(raw);
  const out = {
    ...s,
    theme: s.theme === 'light' ? 'light' : 'dark',
    weeklyGoal: Math.min(7, Math.max(2, Math.round(Number(s.weeklyGoal)) || 5)),
    soundEnabled: s.soundEnabled !== false,
    cloud: { projectId: '', syncKey: '', lastSynced: '', ...obj(s.cloud) },
    sync: { uid: '', pending: {}, prefs: false, ...obj(s.sync) },
    quoteQueues: obj(s.quoteQueues),
    workouts: {},
    breakDays: {},
    skipDays: {},
  };
  for (const [iso, w] of Object.entries(obj(s.workouts))) {
    if (!DATE.test(iso) || !w || typeof w !== 'object') continue;
    out.workouts[iso] = {
      date: iso,
      type: TYPES.some((t) => t.id === w.type) ? w.type : 'Mixed',
      duration: Math.min(300, Math.max(5, Math.round(Number(w.duration)) || 45)),
      mood: mood(w.mood).score,
      loggedHour: Math.min(23, Math.max(0, Math.round(Number(w.loggedHour ?? 12)) || 0)),
      note: String(w.note || '').slice(0, 500),
    };
  }
  for (const iso of Object.keys(obj(s.breakDays))) if (DATE.test(iso) && s.breakDays[iso] && !out.workouts[iso]) out.breakDays[iso] = true;
  for (const iso of Object.keys(obj(s.skipDays))) if (DATE.test(iso) && s.skipDays[iso] && !out.workouts[iso] && !out.breakDays[iso]) out.skipDays[iso] = true;
  return out;
}

// ---------- streaks and the week ----------
const keepsStreak = (state, iso) => Boolean(state.workouts[iso] || state.breakDays[iso]);

export function currentStreak(state, today) {
  let day = keepsStreak(state, today) ? today : addDays(today, -1);
  let n = 0;
  while (keepsStreak(state, day)) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

export function bestStreak(state) {
  let best = 0;
  let run = 0;
  let prev = null;
  for (const iso of allDates(state).filter((d) => keepsStreak(state, d))) {
    run = prev && daysBetween(prev, iso) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = iso;
  }
  return best;
}

export function totals(state, from, to) {
  const list = Object.values(state.workouts).filter((w) => w.date >= from && w.date <= to);
  return { sessions: list.length, minutes: list.reduce((s, w) => s + w.duration, 0), list };
}

export function thisWeek(state, today) {
  const monday = mondayOf(today);
  const { sessions, minutes } = totals(state, monday, addDays(monday, 6));
  const daysLeft = 7 - weekdayIndex(today) - (getDay(state, today) ? 1 : 0);
  const toGo = Math.max(0, state.weeklyGoal - sessions);
  return { monday, sessions, minutes, daysLeft, toGo, possible: toGo <= daysLeft };
}

/** Weeks in a row that reached the goal. A week still in progress adds to it but never breaks it. */
export function goalWeeks(state, today) {
  let monday = mondayOf(today);
  const met = (m) => totals(state, m, addDays(m, 6)).sessions >= state.weeklyGoal;
  let n = met(monday) ? 1 : 0;
  for (monday = addDays(monday, -7); met(monday); monday = addDays(monday, -7)) n++;
  return n;
}

// ---------- logging ----------
/** What the log sheet starts with: your usual for this weekday, else your last workout. */
export function suggest(state, iso) {
  const past = Object.values(state.workouts).filter((w) => w.date < iso).sort((a, b) => (a.date < b.date ? 1 : -1));
  const since = addDays(iso, -56);
  const counts = {};
  for (const w of past) if (w.date >= since && weekdayIndex(w.date) === weekdayIndex(iso)) counts[w.type] = (counts[w.type] || 0) + 1;
  const usual = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const type = usual && usual[1] >= 3 ? usual[0] : past[0]?.type || 'Home Workout';
  return { type, duration: lastDuration(state, type, iso) };
}
export function lastDuration(state, type, before = '9999-99-99') {
  let last = null;
  for (const w of Object.values(state.workouts)) if (w.type === type && w.date < before && (!last || w.date > last.date)) last = w;
  return last?.duration || 45;
}

// ---------- analysis ----------
const average = (list, pick) => (list.length ? list.reduce((s, x) => s + pick(x), 0) / list.length : 0);
const firstWorkout = (state) => Object.keys(state.workouts).sort()[0] || null;

/** Bars for the chart. Weeks are Monday to Sunday; months show days per week so they compare with the goal. */
export function chartBars(state, today, range) {
  const bars = [];
  if (range === 'weeks') {
    const monday = mondayOf(today);
    for (let i = 11; i >= 0; i--) {
      const from = addDays(monday, -7 * i);
      const to = addDays(from, 6);
      const t = totals(state, from, to);
      bars.push({ from, to, sessions: t.sessions, minutes: t.minutes, perWeek: t.sessions, current: i === 0 });
    }
  } else {
    const now = parseISO(today);
    for (let i = 11; i >= 0; i--) {
      const from = toISO(new Date(now.getFullYear(), now.getMonth() - i, 1, 12));
      const to = toISO(new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 12));
      const t = totals(state, from, to);
      const days = daysBetween(from, to > today ? today : to) + 1;
      bars.push({ from, to, sessions: t.sessions, minutes: t.minutes, perWeek: (t.sessions / Math.max(7, days)) * 7, current: i === 0 });
    }
  }
  return bars;
}

export function byType(list, today) {
  const max = {};
  for (const w of list) (max[w.type] ||= []).push(w);
  return Object.entries(max)
    .map(([type, ws]) => ({
      type,
      sessions: ws.length,
      minutes: ws.reduce((s, w) => s + w.duration, 0),
      mood: average(ws, (w) => w.mood),
      daysAgo: daysBetween(ws.map((w) => w.date).sort().at(-1), today),
    }))
    .sort((a, b) => b.sessions - a.sessions || b.minutes - a.minutes);
}

/** How often each weekday gets a workout. An unlogged today doesn't count against its weekday. */
export function byWeekday(state, from, today) {
  const first = firstWorkout(state);
  const days = WEEKDAYS.map((name) => ({ name, trained: 0, total: 0, rate: 0 }));
  if (!first) return days;
  for (let iso = first > from ? first : from; iso <= today; iso = addDays(iso, 1)) {
    if (iso === today && !state.workouts[iso]) continue;
    const d = days[weekdayIndex(iso)];
    d.total++;
    if (state.workouts[iso]) d.trained++;
  }
  for (const d of days) d.rate = d.total ? d.trained / d.total : 0;
  return days;
}

/** Up to three plain sentences, each shown only when there's enough history to back it. */
export function findings(state, today, from) {
  const out = [];
  const first = firstWorkout(state);
  if (!first) return out;
  const { list } = totals(state, from, today);

  if (first <= addDays(today, -55)) {
    const now = totals(state, addDays(today, -27), today).sessions / 4;
    const before = totals(state, addDays(today, -55), addDays(today, -28)).sessions / 4;
    const diff = now - before;
    const text = `${now.toFixed(1)} days a week over the last 4 weeks, ${before.toFixed(1)} in the 4 before.`;
    if (Math.abs(diff) >= 0.5) out.push({ kind: diff > 0 ? 'up' : 'down', title: diff > 0 ? 'You’re training more often' : 'You’re training less often', text });
    else out.push({ kind: 'steady', title: 'You’re holding steady', text });
  }

  const recent = byType(totals(state, addDays(today, -83), today).list, today);
  const missing = recent.filter((t) => t.sessions >= 4 && t.daysAgo >= 14).sort((a, b) => b.daysAgo - a.daysAgo)[0];
  if (missing) out.push({ kind: 'missing', title: `${typeLabel(missing.type)} has gone quiet`, text: `Last done ${missing.daysAgo} days ago, after ${missing.sessions} sessions in 12 weeks.` });

  const types = byType(list, today).filter((t) => t.sessions >= 4).sort((a, b) => b.mood - a.mood);
  if (types.length >= 2 && types[0].mood - types.at(-1).mood >= 0.5) {
    const [best, worst] = [types[0], types.at(-1)];
    out.push({ kind: 'mood', title: `You feel best after ${typeLabel(best.type).toLowerCase()}`, text: `Average mood ${best.mood.toFixed(1)} of 5. ${typeLabel(worst.type)} is lowest at ${worst.mood.toFixed(1)}.` });
  }

  const week = byWeekday(state, from, today);
  if (week.every((d) => d.total >= 5)) {
    const sorted = [...week].sort((a, b) => b.rate - a.rate);
    const [top, low] = [sorted[0], sorted.at(-1)];
    if (top.rate - low.rate >= 0.25) out.push({ kind: 'day', title: `${top.name} is your strongest day`, text: `You train on ${Math.round(top.rate * 100)}% of them. ${low.name} is the weakest at ${Math.round(low.rate * 100)}%.` });
  }
  return out.slice(0, 3);
}

// ---------- made-up starter history ----------
// The first version filled new installs with invented workouts. This rebuilds the exact set it would
// have made on a given day, so those entries (and only untouched ones) can be found and removed.
const SAMPLE_NOTES = [
  'Clean session, kept rest intervals tight.',
  'Low energy starting out, left feeling sharp.',
  'Strong progressive sets today.',
  'Zone 2 incline walk + mobility finish.',
  'Quick sweat to keep the week rolling.',
  'Heavy lower body, glad I showed up.',
];
export function sampleHistory(installed) {
  const workouts = {};
  const breakDays = {};
  const skipDays = {};
  let seed = 42;
  const rand = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const types = TYPES.map((t) => t.id);
  for (let iso = `${installed.slice(0, 4)}-01-01`; iso < installed; iso = addDays(iso, 1)) {
    const ago = daysBetween(iso, installed);
    if (ago <= 18) {
      if (ago === 11) {
        breakDays[iso] = true;
        continue;
      }
      const type = types[(ago * 3) % 5];
      workouts[iso] = {
        date: iso, type,
        duration: [25, 35, 45, 50, 60][ago % 5],
        mood: type === 'LowerBody' ? 5 : [3, 4, 5, 4, 3][ago % 5],
        loggedHour: [7, 8, 9, 18, 7][ago % 5],
        note: SAMPLE_NOTES[ago % 6],
      };
      continue;
    }
    if (ago === 19) {
      skipDays[iso] = true;
      continue;
    }
    if (rand() < (ago < 50 ? 0.68 : 0.56)) {
      const type = types[Math.floor(rand() * 5)];
      const duration = [20, 35, 45, 50, 60, 70][Math.floor(rand() * 6)];
      const m = Math.min(5, Math.max(1, Math.floor(rand() * 5) + 1));
      const loggedHour = rand() < 0.65 ? 6 + Math.floor(rand() * 4) : 17 + Math.floor(rand() * 4);
      workouts[iso] = { date: iso, type, duration, mood: m, loggedHour, note: SAMPLE_NOTES[Math.floor(rand() * 6)] };
    }
  }
  return { workouts, breakDays, skipDays };
}
const sameWorkout = (a, b) => a && b && ['type', 'duration', 'mood', 'loggedHour', 'note'].every((k) => a[k] === b[k]);

export function findSamples(state) {
  let best = [];
  const last = Object.values(state.workouts).filter((w) => SAMPLE_NOTES.includes(w.note)).map((w) => w.date).sort().at(-1);
  if (!last) return best;
  for (let i = 1; i <= 19; i++) {
    const made = sampleHistory(addDays(last, i));
    const hits = Object.keys(made.workouts).filter((iso) => sameWorkout(made.workouts[iso], state.workouts[iso]));
    if (hits.length < 4) continue;
    for (const kind of ['breakDays', 'skipDays']) hits.push(...Object.keys(made[kind]).filter((iso) => state[kind][iso]));
    if (hits.length > best.length) best = hits;
  }
  return best.sort();
}

// ---------- cloud merge ----------
/**
 * Decide what each day should be after reading the cloud. Changes not yet uploaded always win; otherwise the
 * cloud wins. On the first sync nothing local is dropped, because we can't tell "deleted elsewhere" from "never uploaded".
 */
export function planMerge({ local, cloud, pending, first, samples = [] }) {
  const hold = new Set(samples);
  const days = {};
  const push = [];
  const dates = new Set([...allDates(local), ...allDates(cloud), ...Object.keys(pending)]);
  for (const iso of dates) {
    const mine = getDay(local, iso);
    const theirs = getDay(cloud, iso);
    if (pending[iso]) {
      days[iso] = mine;
      push.push(iso);
    } else if (theirs) days[iso] = theirs;
    else if (mine && hold.has(iso)) days[iso] = mine;
    else if (mine && first) {
      days[iso] = mine;
      push.push(iso);
    } else days[iso] = null;
  }
  return { days, push };
}
