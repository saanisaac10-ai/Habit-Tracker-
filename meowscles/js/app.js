import {
  MOODS, TYPES, addDays, allDates, bestStreak, byType, byWeekday, chartBars, cleanState, currentStreak, daysBetween, findSamples, findings,
  getDay, goalWeeks, lastDuration, mondayOf, mood, parseISO, setDay, suggest, thisWeek, toISO, totals, typeLabel, weekdayIndex,
} from './core.js';
import { QUOTES } from './quotes.js';
import { createSync } from './sync.js';
import { crown, icon } from './icons.js';

const KEY = 'meowscles_prod_v2'; // same place the first version saved to
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fmt = (iso, opts) => parseISO(iso).toLocaleDateString('en-GB', opts);
const hours = (min) => (min < 60 ? `${min} min` : `${(min / 60).toFixed(min < 600 ? 1 : 0).replace('.0', '')} h`);
const face = (score) => `assets/mood_${mood(score).score}.png`;
const CAT = 'assets/meowscles_cat.png';
const START = '2026-12-22'; // the owner asked for their history to begin here
const early = () => (state.keepEarly ? [] : allDates(state).filter((iso) => iso < START));
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

let state = load();
let today = toISO(new Date());
let samples = [];
const ui = { view: 'today', month: today.slice(0, 7), range: 'weeks', metric: 'days', bar: 11, cell: null, year: 'grid', shown: 8 };

// ---------- saving ----------
function load() {
  try {
    return cleanState(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return cleanState(null);
  }
}
let saveFailed = false;
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    saveFailed = false;
  } catch {
    if (!saveFailed) toast('This phone is out of storage, so that wasn’t saved.');
    saveFailed = true;
  }
}
const mark = (iso) => state.sync.uid && (state.sync.pending[iso] = `${Date.now()}-${Math.random()}`);

/** Change any number of days at once. Returns a function that puts them back. */
function change(days) {
  const before = days.map(([iso]) => [iso, getDay(state, iso)]);
  for (const [iso, entry] of days) {
    setDay(state, iso, entry);
    mark(iso);
  }
  save();
  render();
  upload();
  return () => change(before);
}

// ---------- cloud ----------
let account = null; // { user, sync }
let cloud = null;
let cloudStatus = '';
const syncText = () => {
  const n = Object.keys(state.sync.pending).length;
  if (cloudStatus === 'syncing') return 'Syncing…';
  if (cloudStatus === 'waiting') return n ? `${plural(n, 'change')} saved here, waiting to upload` : 'Can’t reach the cloud right now';
  return state.cloud.lastSynced ? `Synced at ${state.cloud.lastSynced}` : 'Connected';
};
function upload() {
  if (account) account.sync.changes();
  else if (state.cloud.projectId && state.cloud.syncKey) rest('PATCH').catch(() => {});
}
async function startCloud() {
  try {
    const { connect } = await import('./cloud.js');
    cloud = await connect((user, backend) => {
      account = user && {
        user,
        sync: createSync({
          backend, save, state: () => state,
          onStatus(s) {
            cloudStatus = s;
            if (s === 'synced') state.cloud.lastSynced = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            if (s !== 'syncing') {
              save();
              render();
            } else renderTop();
            if ($('#settings').open) renderSettings();
          },
          onAccountChange: switchAccount,
        }),
      };
      if (account) account.sync.full();
      render();
      if ($('#settings').open) renderSettings();
    });
  } catch (err) {
    console.warn('Cloud sync is unavailable:', err?.message || err);
  }
}
/** Each account keeps its own history on this phone, so two people's workouts never mix. */
function switchAccount(from, to) {
  const pick = ({ workouts, breakDays, skipDays, sync }) => ({ workouts, breakDays, skipDays, sync });
  localStorage.setItem(`meowscles_account_${from}`, JSON.stringify(pick(state)));
  const kept = cleanState(JSON.parse(localStorage.getItem(`meowscles_account_${to}`) || 'null'));
  Object.assign(state, pick(kept));
}
// The first version's own-project sync. Only shown to someone who already set it up.
async function rest(method) {
  const key = state.cloud.syncKey.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(state.cloud.projectId.trim())}/databases/(default)/documents/meowscles_sync/${key}`;
  const { weeklyGoal, workouts, breakDays, skipDays } = state;
  const body = method === 'PATCH' ? JSON.stringify({ fields: { blob: { stringValue: JSON.stringify({ weeklyGoal, workouts, breakDays, skipDays, updatedAt: new Date().toISOString() }) } } }) : undefined;
  const res = await fetch(url, { method, body, headers: body && { 'Content-Type': 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return JSON.parse((await res.json()).fields.blob.stringValue);
}

// ---------- messages ----------
let toastTimer;
let undo = null;
function toast(text, { img, full, sub, onUndo, ms = 3500 } = {}) {
  const el = $('#toast');
  ($('dialog[open]') || document.body).append(el);
  undo = onUndo || null;
  el.innerHTML = `<div>${img ? `<img src="${img}" alt="" class="${full ? 'full' : ''}">` : ''}<p>${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</p>${onUndo ? '<button data-act="undo">Undo</button>' : ''}</div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.innerHTML = ''), ms);
}
function quote(kind) {
  let q = state.quoteQueues[kind];
  if (!Array.isArray(q) || !q.length) q = QUOTES[kind].map((_, i) => [Math.random(), i]).sort().map((x) => x[1]);
  const i = q.shift();
  state.quoteQueues[kind] = q;
  save();
  return QUOTES[kind][i] || QUOTES[kind][0];
}

// ---------- today ----------
function catLine(entry, streak) {
  if (entry?.kind === 'workout') return 'Meowscles approves.';
  if (entry?.kind === 'break') return 'Cat nap mode. Your streak is safe.';
  if (entry?.kind === 'skip') return 'Noted. Back at it tomorrow.';
  if (!allDates(state).length) return 'Log your first workout. I’ll be watching.';
  if (!streak) return 'Staring at you, silently.';
  const h = new Date().getHours();
  return h < 5 ? 'Shouldn’t you be asleep?' : h < 12 ? 'Early claws get the gains.' : h < 17 ? 'Midday session? Bold move.' : h < 21 ? 'Prime time for meowscles.' : 'Still time for 20 minutes.';
}

function heroCard() {
  const entry = getDay(state, today);
  const streak = currentStreak(state, today);
  const best = bestStreak(state);
  const missed = !streak && best > 0 && entry?.kind !== 'skip';
  const doneRow = entry && (entry.kind === 'workout'
    ? { pic: `<img src="${face(entry.mood)}" alt="">`, title: `${typeLabel(entry.type)}, ${entry.duration} min`, sub: `Feeling ${mood(entry.mood).label.toLowerCase()}` }
    : { pic: `<span class="glyph">${icon(entry.kind === 'break' ? 'rest' : 'skip')}</span>`, title: entry.kind === 'break' ? 'Rest day' : 'Skipped today', sub: entry.kind === 'break' ? 'Counts towards your streak' : 'Logged honestly' });
  return `<section class="hero ${missed ? 'missed' : ''}">
    <div class="cat">${streak >= 7 ? crown : ''}<img src="${CAT}" alt="Meowscles the cat with a dumbbell" width="242" height="280"></div>
    <div class="top">
      <div class="big ${streak > 99 ? 'wide' : ''}">${streak}</div>
      <div class="unit">day streak</div>
      <div class="best">${streak && streak >= best ? 'Your best yet' : `Best: ${plural(best, 'day')}`}</div>
    </div>
    <p class="line">${catLine(entry, streak)}</p>
    ${entry
      ? `<button class="done" data-act="log" data-day="${today}">${doneRow.pic}<span class="grow"><b>${doneRow.title}</b><small>${doneRow.sub}</small></span><small>Edit</small></button>`
      : `<button class="cta" data-act="log" data-day="${today}">${icon('plus')} Log today</button>`}
  </section>`;
}

function dayClass(iso) {
  const e = getDay(state, iso);
  return e ? { workout: 'w', break: 'r', skip: 's' }[e.kind] : '';
}
const dayName = (iso) => {
  const e = getDay(state, iso);
  return `${fmt(iso, { weekday: 'long', day: 'numeric', month: 'long' })}: ${!e ? 'nothing logged' : e.kind === 'workout' ? `${typeLabel(e.type)}, ${e.duration} minutes` : e.kind === 'break' ? 'rest day' : 'skipped'}`;
};

function weekCard() {
  const w = thisWeek(state, today);
  const run = goalWeeks(state, today);
  const runText = run > 1 ? ` <b>${run} weeks in a row</b> on goal.` : '';
  const text = !w.toGo ? `<b>Goal met.</b>${runText || ' Anything more is a bonus.'}`
    : w.possible ? `<b>${w.toGo} to go</b>, with ${plural(w.daysLeft, 'day')} left.${runText}`
    : `The goal is out of reach this week. Another session still counts.`;
  return `<section class="card">
    <div class="head"><h2>This week</h2><div class="goal">${w.sessions} <span>of ${state.weeklyGoal} days</span></div></div>
    <div class="week">${DOW.map((d, i) => {
      const iso = addDays(w.monday, i);
      const e = getDay(state, iso);
      const inside = !e ? '' : e.kind === 'workout' ? e.duration : icon(e.kind === 'break' ? 'rest' : 'skip', 16);
      return `<button data-act="log" data-day="${iso}" class="${iso === today ? 'today' : ''}" ${iso > today ? 'disabled' : ''} aria-label="${dayName(iso)}">${d}<span class="dot ${dayClass(iso)}">${inside}</span></button>`;
    }).join('')}</div>
    <p class="note">${text}</p>
  </section>`;
}

function askCard() {
  const old = early();
  if (old.length) {
    return `<section class="card ask"><h2>Start from ${fmt(START, { day: 'numeric', month: 'long' })}?</h2>
      <p>This removes ${plural(old.length, 'entry', 'entries')} before that date${state.sync.uid ? ', here and in the cloud' : ''}. Everything from ${fmt(START, { day: 'numeric', month: 'long' })} on stays.</p>
      <div class="row"><button class="btn main" data-act="start-fresh">Remove ${old.length}</button><button class="btn" data-act="keep-early">Keep them</button></div></section>`;
  }
  if (samples.length && !state.samplesKept) {
    return `<section class="card ask"><h2>${plural(samples.length, 'entry', 'entries')} here ${samples.length === 1 ? 'isn’t' : 'aren’t'} yours</h2>
      <p>The first version filled the app with made-up workouts. They’re inflating your streak and insights. Anything you logged or edited stays.</p>
      <div class="row"><button class="btn main" data-act="drop-samples">Remove them</button><button class="btn" data-act="keep-samples">Keep them</button></div></section>`;
  }
  const y = addDays(today, -1);
  const first = allDates(state)[0];
  if (!first || first >= y || getDay(state, y)) return '';
  const saved = currentStreak(state, addDays(y, -1));
  return `<section class="card ask"><h2>Yesterday is blank</h2>
    <p>${saved > 1 ? `Did you train or rest? Your ${saved}-day streak depends on it.` : 'Did you train, rest or skip?'}</p>
    <div class="row"><button class="btn main" data-act="log" data-day="${y}">Trained</button><button class="btn" data-act="flag" data-kind="break" data-day="${y}">Rested</button><button class="btn" data-act="flag" data-kind="skip" data-day="${y}">Skipped</button></div></section>`;
}

function monthCard() {
  const first = `${ui.month}-01`;
  const d = parseISO(first);
  const count = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const last = `${ui.month}-${count}`;
  const t = totals(state, first, last);
  const rests = Object.keys(state.breakDays).filter((x) => x.startsWith(ui.month)).length;
  const joined = (iso) => state.workouts[iso] || state.breakDays[iso];
  let cells = DOW.map((x) => `<span class="dow" aria-hidden="true">${x}</span>`).join('') + '<span></span>'.repeat(weekdayIndex(first));
  for (let i = 0; i < count; i++) {
    const iso = addDays(first, i);
    const col = weekdayIndex(iso);
    const left = col > 0 && i > 0 && joined(addDays(iso, -1));
    const right = col < 6 && i < count - 1 && joined(addDays(iso, 1));
    const band = joined(iso) && (left || right) ? `<span class="band ${left ? '' : 'start'} ${right ? '' : 'end'}"></span>` : '';
    cells += `<button data-act="log" data-day="${iso}" class="${iso === today ? 'today' : ''}" ${iso > today ? 'disabled' : ''} aria-label="${dayName(iso)}">${band}<span class="dot ${dayClass(iso)}">${i + 1}</span></button>`;
  }
  const parts = [plural(t.sessions, 'workout'), t.minutes && hours(t.minutes), rests && plural(rests, 'rest day')].filter(Boolean);
  return `<section class="card" id="month">
    <div class="head"><button class="iconbtn" style="margin:-8px 0 -8px -12px" data-act="month" data-by="-1" aria-label="Previous month">${icon('left')}</button>
      <div style="text-align:center"><h2>${fmt(first, { month: 'long', year: 'numeric' })}</h2><div class="small soft">${parts.join(', ')}</div></div>
      <button class="iconbtn" style="margin:-8px -12px -8px 0" data-act="month" data-by="1" aria-label="Next month" ${ui.month >= today.slice(0, 7) ? 'disabled' : ''}>${icon('right')}</button></div>
    <div class="month">${cells}</div>
  </section>`;
}

// ---------- insights ----------
const seg = (act, value, options) => `<div class="seg">${options.map(([v, l]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${v === String(value)}">${l}</button>`).join('')}</div>`;

function insights() {
  const bars = chartBars(state, today, ui.range);
  const from = bars[0].from;
  const t = totals(state, from, today);
  const pick = seg('range', ui.range, [['weeks', '12 weeks'], ['months', '12 months']]);
  if (!Object.keys(state.workouts).length) {
    return `<section class="hero"><div class="cat"><img src="${CAT}" alt="" width="242" height="280"></div><div class="top"><h2 style="font-size:24px;line-height:1.15">Nothing to judge yet</h2></div><p class="line">Log a few workouts and I’ll tell you what I notice.</p><button class="cta" data-act="log" data-day="${today}">${icon('plus')} Log today</button></section>`;
  }
  const avgMood = t.sessions ? t.list.reduce((s, w) => s + w.mood, 0) / t.sessions : 0;
  const found = findings(state, today, from);
  return `${pick}
    <section class="stats"><div><b>${t.sessions}</b><span>workouts</span></div><div><b>${Math.round(t.minutes / 60)}<small style="font-size:18px"> h</small></b><span>trained</span></div><div><b>${avgMood ? avgMood.toFixed(1) : '–'}</b><span>average mood of 5</span></div></section>
    <section class="card find">${found.length
      ? found.map((f) => `<div><i>${icon(f.kind)}</i><span><b>${f.title}</b><p>${f.text}</p></span></div>`).join('')
      : `<div><i>${icon('missing')}</i><span><b>Still getting to know you</b><p>Patterns show up here after a few more weeks of logging.</p></span></div>`}</section>
    ${barsCard(bars)}${weekdayCard(from)}${mixCard(t.list)}${yearCard()}${historyCard()}`;
}

function barsCard(bars) {
  const time = ui.metric === 'time';
  const value = (b) => (time ? b.minutes : b.perWeek);
  const top = Math.max(time ? 60 : state.weeklyGoal, ...bars.map(value)) * 1.06;
  const b = bars[ui.bar];
  const weeks = ui.range === 'weeks';
  const name = weeks ? (b.current ? 'This week' : `${fmt(b.from, { day: 'numeric', month: 'short' })} to ${fmt(b.to, { day: 'numeric', month: 'short' })}`) : fmt(b.from, { month: 'long', year: 'numeric' });
  const goal = weeks && b.sessions >= state.weeklyGoal ? ', goal met' : '';
  return `<section class="card"><div class="head"><h2>${time ? 'Training time' : 'Days a week'}</h2><div style="width:148px">${seg('metric', ui.metric, [['days', 'Days'], ['time', 'Time']])}</div></div>
    <div class="bars">${bars.map((x, i) => `<button data-act="bar" data-i="${i}" aria-pressed="${i === ui.bar}" aria-label="${fmt(x.from, weeks ? { day: 'numeric', month: 'long' } : { month: 'long' })}: ${plural(x.sessions, 'workout')}, ${hours(x.minutes)}"><i style="height:${(value(x) / top) * 100}%"></i></button>`).join('')}
      ${time ? '' : `<span class="line" style="bottom:${(state.weeklyGoal / top) * 100}%"></span>`}</div>
    <div class="axis"><span>${fmt(bars[0].from, weeks ? { day: 'numeric', month: 'short' } : { month: 'short' })}</span>${time ? '' : `<span>Dashed line: your goal of ${state.weeklyGoal}</span>`}<span>${weeks ? 'Now' : fmt(b.current ? b.from : bars[11].from, { month: 'short' })}</span></div>
    <p class="read"><b>${name}</b><br><span class="soft small">${plural(b.sessions, 'workout')}, ${hours(b.minutes)}${weeks ? '' : `, ${b.perWeek.toFixed(1)} days a week`}${goal}</span></p></section>`;
}

function weekdayCard(from) {
  const days = byWeekday(state, from, today);
  return `<section class="card"><h2 style="font-size:18px;font-weight:750">Which days you show up</h2>
    <div class="days">${days.map((d, i) => `<div aria-label="${d.name}: trained ${d.trained} of ${d.total}"><div class="tube"><i style="height:${d.rate * 100}%"></i></div><b>${d.total ? `${Math.round(d.rate * 100)}%` : '–'}</b>${DOW[i]}</div>`).join('')}</div></section>`;
}

function mixCard(list) {
  const mix = byType(list, today);
  if (!mix.length) return '';
  const ago = (n) => (n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
  return `<section class="card"><h2 style="font-size:18px;font-weight:750">What you do, and how it feels</h2>
    <div class="mix">${mix.map((m) => `<div class="l"><img src="${face(m.mood)}" alt="${mood(m.mood).label} on average"><div class="g"><div class="t">${typeLabel(m.type)}<span>${m.sessions}×, last ${ago(m.daysAgo)}</span></div><div class="bar"><i style="width:${(m.sessions / mix[0].sessions) * 100}%"></i></div></div></div>`).join('')}</div>
    <p class="note small">Each face is your average mood after that workout.</p></section>`;
}

function yearCard() {
  const toggle = `<div style="width:130px">${seg('year', ui.year, [['grid', 'Grid'], ['sky', 'Sky']])}</div>`;
  if (ui.year === 'sky') {
    return `<section class="card"><div class="head"><h2>Night sky</h2>${toggle}</div><canvas class="sky" id="sky" role="img" aria-label="The last 12 weeks as star clusters"></canvas><div class="foot" id="skytext"></div></section>`;
  }
  const start = addDays(mondayOf(today), -52 * 7);
  let cells = '';
  let shownMonth = '';
  for (let w = 0; w < 53; w++) {
    const monday = addDays(start, w * 7);
    const m = monday.slice(0, 7);
    cells += `<span>${m !== shownMonth && w < 51 && (w > 0 || Number(monday.slice(8)) < 15) ? fmt(monday, { month: 'short' }) : ''}</span>`;
    shownMonth = m;
    for (let i = 0; i < 7; i++) {
      const iso = addDays(monday, i);
      const x = state.workouts[iso];
      const c = iso > today ? 'off' : x ? (x.duration >= 55 ? 'l3' : x.duration >= 35 ? 'l2' : 'l1') : state.breakDays[iso] ? 'b' : '';
      cells += `<i class="${c} ${ui.cell === iso ? 'on' : ''}" ${c === 'off' ? '' : `data-act="cell" data-day="${iso}"`}></i>`;
    }
  }
  const detail = ui.cell
    ? `<span>${dayName(ui.cell)}</span><button class="btn" style="flex:none;min-height:36px;font-size:14px" data-act="log" data-day="${ui.cell}">Edit</button>`
    : `<span>Tap a square for details</span><span class="key">Shorter<i style="background:var(--train-1)"></i><i style="background:var(--train-2)"></i><i style="background:var(--train)"></i>Longer</span>`;
  return `<section class="card"><div class="head"><h2>Your year</h2>${toggle}</div><div class="year"><div class="grid" role="img" aria-label="${totals(state, start, today).sessions} workouts in the last year">${cells}</div></div><div class="foot">${detail}</div></section>`;
}

function historyCard() {
  const list = Object.values(state.workouts).sort((a, b) => (a.date < b.date ? 1 : -1));
  return `<section class="card"><h2 style="font-size:18px;font-weight:750">History</h2><div class="hist">${list.slice(0, ui.shown).map((w) => `
    <button data-act="log" data-day="${w.date}"><img src="${face(w.mood)}" alt="${mood(w.mood).label}"><span class="g"><b>${typeLabel(w.type)}</b><small>${esc(w.note) || mood(w.mood).label}</small></span><span class="d">${w.duration} min<small>${fmt(w.date, { day: 'numeric', month: 'short' })}</small></span></button>`).join('')}</div>
    ${list.length > ui.shown ? `<div class="row"><button class="btn" data-act="more">Show more</button></div>` : ''}</section>`;
}

let skyWeeks = [];
let skyPick = 11;
function drawSky() {
  const el = $('#sky');
  if (!el) return;
  const W = el.clientWidth;
  const H = 230;
  const dpr = window.devicePixelRatio || 1;
  el.width = W * dpr;
  el.height = H * dpr;
  const g = el.getContext('2d');
  g.scale(dpr, dpr);
  g.fillStyle = '#0D0C18';
  g.fillRect(0, 0, W, H);
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(255,255,255,${0.08 + rnd() * 0.2})`;
    g.beginPath();
    g.arc(rnd() * W, rnd() * H, 0.5 + rnd() * 0.9, 0, 7);
    g.fill();
  }
  const colors = ['#0EA5E9', '#10B981', '#F97316', '#FACC15', '#22C55E'];
  skyWeeks = chartBars(state, today, 'weeks').map((b, i) => {
    const row = Math.floor(i / 4);
    const col = row % 2 ? 3 - (i % 4) : i % 4;
    const cx = 44 + (col / 3) * (W - 88) + (rnd() - 0.5) * 12;
    const cy = 42 + (row / 2) * (H - 84) + (rnd() - 0.5) * 12;
    const ws = totals(state, b.from, b.to).list.sort((x, y) => (x.date < y.date ? -1 : 1));
    const stars = ws.map((w, j) => {
      const a = (j / ws.length) * Math.PI * 2 + i * 0.7;
      const dist = ws.length === 1 ? 0 : 9 + (j % 2) * 8;
      return { x: cx + Math.cos(a) * dist, y: cy + Math.sin(a) * dist, r: Math.min(5, Math.max(2.1, 1.5 + (w.duration / 60) * 3.2)), color: colors[mood(w.mood).score - 1] };
    });
    return { ...b, cx, cy, stars, met: b.sessions >= state.weeklyGoal };
  });
  skyWeeks.forEach((c, i) => {
    const n = skyWeeks[i + 1];
    if (c.met && n?.met) {
      g.beginPath(); g.moveTo(c.cx, c.cy); g.lineTo(n.cx, n.cy);
      g.strokeStyle = 'rgba(232,255,82,.4)'; g.lineWidth = 1.2; g.stroke();
    }
    if (i === skyPick) {
      g.beginPath(); g.arc(c.cx, c.cy, 25, 0, 7);
      g.strokeStyle = 'rgba(232,255,82,.6)'; g.lineWidth = 1; g.setLineDash([3, 3]); g.stroke(); g.setLineDash([]);
    }
    g.beginPath();
    c.stars.forEach((s) => g.lineTo(s.x, s.y));
    if (c.met) g.closePath();
    g.strokeStyle = 'rgba(255,255,255,.26)'; g.lineWidth = 0.9; g.stroke();
    for (const s of c.stars) {
      const glow = g.createRadialGradient(s.x, s.y, 0.5, s.x, s.y, s.r * 3);
      glow.addColorStop(0, s.color); glow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = glow; g.beginPath(); g.arc(s.x, s.y, s.r * 3, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(s.x, s.y, s.r * 0.65, 0, 7); g.fill();
    }
  });
  const p = skyWeeks[skyPick];
  $('#skytext').innerHTML = `<span><b style="color:var(--text)">${p.current ? 'This week' : `Week of ${fmt(p.from, { day: 'numeric', month: 'short' })}`}</b>, ${plural(p.sessions, 'workout')}, ${hours(p.minutes)}</span><span>Lines join goal weeks</span>`;
}

// ---------- page ----------
function renderTop() {
  const n = Object.keys(state.sync.pending).length;
  const photo = account?.user.photoURL;
  $('#top').innerHTML = `<h1>${ui.view === 'today' ? fmt(today, { weekday: 'long', day: 'numeric', month: 'short' }) : 'Insights'}</h1>
    <button class="iconbtn ${account && n && cloudStatus === 'waiting' ? 'wait' : ''}" data-act="settings" aria-label="Settings">${photo ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer">` : icon('sliders', 22)}</button>`;
}
function render() {
  document.documentElement.classList.toggle('dark', state.theme === 'dark');
  $('meta[name=theme-color]').content = state.theme === 'dark' ? '#0B0B0D' : '#EFF0F3';
  samples = state.samplesKept ? [] : findSamples(state);
  renderTop();
  const yearScroll = $('.year')?.scrollLeft;
  $('#view').innerHTML = ui.view === 'today' ? heroCard() + askCard() + weekCard() + monthCard() : insights();
  const year = $('.year');
  if (year) year.scrollLeft = yearScroll ?? year.scrollWidth;
  drawSky();
  $('#nav').innerHTML = [['today', 'flame', 'Today'], ['insights', 'chart', 'Insights']]
    .map(([v, i, l]) => `<button data-act="view" data-v="${v}" ${ui.view === v ? 'aria-current="page"' : ''}>${icon(i)} ${l}</button>`).join('');
}

// ---------- log sheet ----------
const DIAL = { min: 5, max: 120, r: 70 };
const RING = 2 * Math.PI * DIAL.r;
let draft = null;

function draftFor(iso) {
  const e = getDay(state, iso);
  if (e?.kind === 'workout') return { iso, was: e.kind, type: e.type, duration: e.duration, mood: e.mood, note: e.note };
  return { iso, was: e?.kind || '', ...suggest(state, iso), mood: 0, note: '' };
}
function openLog(iso) {
  if (iso > today) return;
  draft = draftFor(iso);
  renderLog();
  if (!$('#log').open) $('#log').showModal();
  $('#log').scrollTop = 0;
}
/** Moving to another day keeps what you've filled in, unless that day already has its own entry. */
function moveDay(by) {
  const iso = addDays(draft.iso, by);
  if (iso > today) return;
  const mine = draft.was ? draft.mine : draft; // an unsaved draft, kept while you pass over logged days
  if (getDay(state, iso)) draft = { ...draftFor(iso), mine };
  else draft = mine ? { ...mine, iso } : draftFor(iso);
  renderLog();
}
function renderLog() {
  const { iso, was } = draft;
  const ago = daysBetween(iso, today);
  const rel = ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : fmt(iso, { weekday: 'long' });
  const state2 = { workout: 'Logged', break: 'Rest day', skip: 'Skipped' }[was];
  $('#log').innerHTML = `<div class="grab"></div>
    <div class="head"><div class="daynav"><button class="iconbtn" data-act="move" data-by="-1" aria-label="Day before">${icon('left')}</button>
      <h2>${rel}<small>${fmt(iso, { day: 'numeric', month: 'long' })}${state2 ? `, ${state2.toLowerCase()}` : ''}</small></h2>
      <button class="iconbtn" data-act="move" data-by="1" aria-label="Day after" ${ago === 0 ? 'disabled' : ''}>${icon('right')}</button></div>
      <button class="iconbtn x" data-act="close" aria-label="Close">${icon('x', 18)}</button></div>
    <div class="pills" role="group" aria-label="Workout">${TYPES.map((t) => `<button data-act="type" data-v="${t.id}" aria-pressed="${t.id === draft.type}">${t.label}</button>`).join('')}</div>
    <div class="dialrow"><button class="step" data-act="mins" data-by="-5" aria-label="5 minutes less">−5</button>
      <div class="dial" id="dial" role="slider" tabindex="0" aria-label="Minutes" aria-valuemin="5" aria-valuemax="300"><svg viewBox="0 0 172 172">
        <circle cx="86" cy="86" r="${DIAL.r}" fill="none" stroke="var(--raised)" stroke-width="16"/>
        <circle id="arc" cx="86" cy="86" r="${DIAL.r}" fill="none" stroke="var(--train)" stroke-width="16" stroke-linecap="round" stroke-dasharray="${RING}" transform="rotate(-90 86 86)"/>
        <circle id="knob" r="11" fill="#fff" stroke="#16060D" stroke-width="3"/></svg><div class="v"><span id="mins"></span><small>min</small></div></div>
      <button class="step" data-act="mins" data-by="5" aria-label="5 minutes more">+5</button></div>
    <div class="moods ${draft.mood ? 'picked' : ''}" role="group" aria-label="How did it feel?">${MOODS.map((m) => `<button data-act="mood" data-v="${m.score}" aria-pressed="${m.score === draft.mood}"><img src="${face(m.score)}" alt="" width="120" height="120">${m.label}</button>`).join('')}</div>
    <input class="field" id="note" maxlength="500" placeholder="Add a note" aria-label="Note" autocomplete="off" value="${esc(draft.note)}">
    <button class="cta" data-act="save" ${draft.mood ? '' : 'disabled'}>${draft.mood ? (was === 'workout' ? 'Save changes' : 'Save workout') : 'How did it feel?'}</button>
    <div class="row" style="margin-top:10px">${was === 'break' ? '' : `<button class="btn" data-act="flag" data-kind="break" data-day="${iso}">${icon('rest', 18)} Rest day</button>`}${was === 'skip' ? '' : `<button class="btn" data-act="flag" data-kind="skip" data-day="${iso}">${icon('skip', 18)} Skipped</button>`}${was ? `<button class="btn danger" data-act="clear">Clear</button>` : ''}</div>`;
  setMinutes(draft.duration);
}
function setMinutes(value, click) {
  const v = Math.min(300, Math.max(5, Math.round(value / 5) * 5 || 5));
  if (click && v !== draft.duration) tick();
  draft.duration = click ? v : value;
  const frac = Math.min(1, (draft.duration - DIAL.min) / (DIAL.max - DIAL.min));
  $('#arc').style.strokeDashoffset = RING * (1 - Math.max(0.002, frac * 0.999));
  const a = (frac * 360 - 90) * (Math.PI / 180);
  $('#knob').setAttribute('cx', 86 + Math.cos(a) * DIAL.r);
  $('#knob').setAttribute('cy', 86 + Math.sin(a) * DIAL.r);
  $('#mins').textContent = draft.duration;
  $('#dial').setAttribute('aria-valuenow', draft.duration);
}
let audio;
function tick() {
  if (!state.soundEnabled) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const o = audio.createOscillator();
    const g = audio.createGain();
    const t = audio.currentTime;
    o.type = 'triangle';
    o.frequency.setValueAtTime(1150, t);
    o.frequency.exponentialRampToValueAtTime(320, t + 0.012);
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(t + 0.016);
  } catch {}
}
function dialAt(e, start) {
  const r = $('#dial').getBoundingClientRect();
  let deg = (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180) / Math.PI + 90;
  if (deg < 0) deg += 360;
  let frac = deg / 360;
  const was = Math.min(1, (draft.duration - DIAL.min) / (DIAL.max - DIAL.min));
  if (!start && Math.abs(frac - was) > 0.5) frac = was > 0.5 ? 1 : 0; // stop at the ends instead of jumping across the top
  setMinutes(DIAL.min + frac * (DIAL.max - DIAL.min), true);
}

function saved(kind, iso, back, extra) {
  $('#log').close();
  const w = thisWeek(state, today);
  const streak = currentStreak(state, today);
  toast(quote(kind), { ...extra, sub: kind === 'skip' ? 'Logged honestly' : `Day ${streak}, ${w.sessions} of ${state.weeklyGoal} this week`, onUndo: back, ms: 6500 });
}
function saveWorkout() {
  const { iso, type, duration, mood: m } = draft;
  const old = state.workouts[iso];
  const loggedHour = old ? old.loggedHour : iso === today ? new Date().getHours() : 12;
  const back = change([[iso, { kind: 'workout', type, duration, mood: m, loggedHour, note: $('#note').value.trim() }]]);
  saved('workout', iso, back, { img: face(m) });
}

// ---------- settings ----------
let armed = '';
const sure = (id, label, again) => `<button class="btn danger" data-act="${id}">${armed === id ? again : label}</button>`;
function renderSettings() {
  const u = account?.user;
  $('#settings').innerHTML = `<div class="grab"></div><div class="head"><h2>Settings</h2><button class="iconbtn x" data-act="close" aria-label="Close">${icon('x', 18)}</button></div>
    <div class="group"><b>Weekly goal</b>${seg('goal', state.weeklyGoal, [2, 3, 4, 5, 6, 7].map((n) => [String(n), n]))}<p class="note small" style="margin-top:10px">Days you want to train each week. Rest days keep your streak but don’t count towards this.</p></div>
    <div class="group"><div class="line2"><b>Dark theme</b><button class="switch" role="switch" aria-label="Dark theme" aria-checked="${state.theme === 'dark'}" data-act="theme"></button></div>
      <div class="line2"><b>Dial clicks</b><button class="switch" role="switch" aria-label="Dial clicks" aria-checked="${state.soundEnabled}" data-act="sound"></button></div></div>
    <div class="group"><b>Backup and sync</b>${u
      ? `<p class="note small" style="margin-top:4px">${esc(u.email || u.displayName)}<br>${syncText()}</p><div class="row"><button class="btn" data-act="sync">Sync now</button><button class="btn" data-act="signout">Sign out</button></div>`
      : `<p class="note small" style="margin-top:4px">Sign in to keep your workouts safe and use them on another phone. Without it, they live only on this one.</p><div class="row"><button class="btn main" data-act="signin">Continue with Google</button></div>`}
      ${state.cloud.projectId && state.cloud.syncKey ? `<p class="note small">Your own Firebase project: ${esc(state.cloud.projectId)}</p><div class="row"><button class="btn" data-act="rest-up">Upload</button><button class="btn" data-act="rest-down">Download</button></div>` : ''}</div>
    <div class="group"><b>Your data</b><div class="row"><button class="btn" data-act="export">Save a copy</button><button class="btn" data-act="import">Restore a copy</button></div>
      <div class="row" style="margin-top:8px">${sure('erase', 'Erase everything', account ? 'Tap again to erase here and in the cloud' : 'Tap again to erase')}</div><input type="file" id="file" accept="application/json,.json" hidden></div>`;
}
const pref = () => {
  if (state.sync.uid) state.sync.prefs = true;
  save();
  render();
  if ($('#settings').open) renderSettings();
  clearTimeout(pref.t);
  pref.t = setTimeout(() => account?.sync.full(), 1200);
};
function replaceAll(next) {
  const dates = new Set([...allDates(state), ...allDates(next)]);
  return change([...dates].map((iso) => [iso, getDay(next, iso)]));
}
async function restore(file) {
  try {
    const raw = JSON.parse(await file.text());
    if (!raw || typeof raw.workouts !== 'object' || !raw.workouts) throw new Error('not a backup');
    const next = cleanState(raw);
    const back = replaceAll(next);
    $('#settings').close();
    toast(`${plural(allDates(next).length, 'day')} restored`, { onUndo: back, ms: 9000 });
  } catch {
    toast('That file isn’t a Meowscles backup.');
  }
}

// ---------- actions ----------
const actions = {
  view: (d) => { ui.view = d.v; render(); scrollTo(0, 0); },
  log: (d) => openLog(d.day),
  close: () => $('dialog[open]')?.close(),
  move: (d) => { draft.note = $('#note').value; moveDay(Number(d.by)); },
  type: (d) => {
    draft.note = $('#note').value;
    draft.type = d.v;
    if (draft.was !== 'workout') draft.duration = lastDuration(state, d.v, draft.iso);
    renderLog();
  },
  mins: (d) => setMinutes(draft.duration + Number(d.by), true),
  mood: (d) => { draft.note = $('#note').value; draft.mood = Number(d.v); renderLog(); },
  save: saveWorkout,
  flag: (d) => saved(d.kind, d.day, change([[d.day, { kind: d.kind }]]), d.kind === 'break' ? { img: CAT, full: true } : { img: face(1) }),
  clear: () => { const back = change([[draft.iso, null]]); $('#log').close(); toast('Cleared', { onUndo: back, ms: 6500 }); },
  undo: () => { const back = undo; toast('Undone', { ms: 1500 }); back?.(); },
  month: (d) => { const m = parseISO(`${ui.month}-01`); m.setMonth(m.getMonth() + Number(d.by)); const next = toISO(m).slice(0, 7); if (next <= today.slice(0, 7)) { ui.month = next; render(); } },
  range: (d) => { ui.range = d.v; ui.bar = 11; render(); },
  metric: (d) => { ui.metric = d.v; render(); },
  bar: (d) => { ui.bar = Number(d.i); render(); },
  year: (d) => { ui.year = d.v; render(); },
  cell: (d) => { ui.cell = ui.cell === d.day ? null : d.day; render(); },
  more: () => { ui.shown += 20; render(); },
  'start-fresh': () => {
    const old = early();
    try {
      localStorage.setItem('meowscles_before_reset', JSON.stringify(state)); // a way back after Undo has gone
    } catch {
      return toast('This phone is out of storage, so nothing was removed.');
    }
    const back = change(old.map((iso) => [iso, null]));
    toast(`${plural(old.length, 'entry', 'entries')} removed`, { sub: `Your history starts on ${fmt(START, { day: 'numeric', month: 'long' })}`, onUndo: back, ms: 9000 });
  },
  'keep-early': () => { state.keepEarly = true; save(); render(); },
  'drop-samples': () => { const n = samples.length; const back = change(samples.map((iso) => [iso, null])); toast(`${plural(n, 'made-up entry', 'made-up entries')} removed`, { onUndo: back, ms: 9000 }); },
  'keep-samples': () => { samples.forEach(mark); state.samplesKept = true; save(); render(); upload(); },
  settings: () => { armed = ''; renderSettings(); $('#settings').showModal(); },
  goal: (d) => { state.weeklyGoal = Number(d.v); pref(); },
  theme: () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; pref(); },
  sound: () => { state.soundEnabled = !state.soundEnabled; pref(); tick(); },
  async signin() {
    if (!cloud) return toast('Can’t reach Google right now. Check your connection and try again.');
    try {
      await cloud.signIn();
    } catch (err) {
      const quiet = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(err?.code);
      if (!quiet) toast(err?.code === 'auth/popup-blocked' ? 'Allow pop-ups for this page, then try again.' : 'Sign-in didn’t work. Try again.');
    }
  },
  signout: async () => { await cloud.signOut(); toast('Signed out. Your workouts are still on this phone.'); },
  sync: () => account?.sync.full(),
  'rest-up': () => rest('PATCH').then(() => toast('Uploaded'), () => toast('Upload didn’t work')),
  'rest-down': () => rest('GET').then((raw) => { const back = replaceAll(cleanState(raw)); toast('Downloaded', { onUndo: back, ms: 9000 }); }, () => toast('Download didn’t work')),
  export() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.download = `meowscles-backup-${today}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  },
  import: () => $('#file').click(),
  erase() {
    if (armed !== 'erase') { armed = 'erase'; return renderSettings(); }
    armed = '';
    const uid = state.sync.uid;
    // Signed out: forget the link too, so signing back in brings the cloud copy back instead of deleting it.
    if (!account) state.sync = { uid: '', pending: {}, prefs: false };
    const back = replaceAll(cleanState(null));
    $('#settings').close();
    toast('Everything erased', { onUndo: () => { if (!account) state.sync.uid = uid; back(); }, ms: 9000 });
  },
};

document.addEventListener('click', (e) => {
  const sheet = e.target.closest?.('dialog');
  if (sheet && e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) return sheet.close();
  if (e.target.id === 'sky') {
    const r = e.target.getBoundingClientRect();
    const near = skyWeeks.map((c, i) => [Math.hypot(c.cx - e.clientX + r.left, c.cy - e.clientY + r.top), i]).sort((a, b) => a[0] - b[0])[0];
    if (near[0] < 48) { skyPick = near[1]; drawSky(); }
    return;
  }
  const el = e.target.closest?.('[data-act]');
  if (el && !el.disabled) actions[el.dataset.act]?.(el.dataset);
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'file' && e.target.files[0]) restore(e.target.files[0]);
});

let drag = null;
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest?.('#dial')) { drag = { dial: true }; dialAt(e, true); }
  else if (e.target.closest?.('.grab')) drag = { sheet: e.target.closest('dialog'), y: e.clientY };
  else if (e.target.closest?.('#month')) drag = { month: true, x: e.clientX, y: e.clientY };
});
document.addEventListener('pointermove', (e) => {
  if (drag?.dial) dialAt(e);
  else if (drag?.sheet) drag.sheet.style.transform = `translateY(${Math.max(0, e.clientY - drag.y)}px)`;
});
const drop = (e) => {
  const d = drag;
  drag = null;
  if (d?.sheet) {
    d.sheet.style.transform = '';
    if (e.clientY - d.y > 70) d.sheet.close();
  }
  if (d?.month && Math.abs(e.clientX - d.x) > 48 && Math.abs(e.clientY - d.y) < 40) actions.month({ by: e.clientX < d.x ? 1 : -1 });
};
document.addEventListener('pointerup', drop);
document.addEventListener('pointercancel', drop);
document.addEventListener('keydown', (e) => {
  if (e.target.id !== 'dial') return;
  const by = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5 }[e.key];
  if (by) { e.preventDefault(); setMinutes(draft.duration + by, true); }
});
for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', () => document.body.append($('#toast')));

// A home-screen app can stay open for days: follow the date, and sync again whenever it comes back.
function wake() {
  const now = toISO(new Date());
  if (now !== today) {
    if (ui.month === today.slice(0, 7)) ui.month = now.slice(0, 7);
    today = now;
    render();
  }
}
let lastSync = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  wake();
  if (!cloud) startCloud();
  else if (Date.now() - lastSync > 60000) { lastSync = Date.now(); account?.sync.full(); }
});
setInterval(wake, 30000);
addEventListener('online', () => (cloud ? account?.sync.full() : startCloud()));

render();
startCloud();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
