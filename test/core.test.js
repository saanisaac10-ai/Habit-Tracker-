import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../meowscles/js/core.js';
import { createSync } from '../meowscles/js/sync.js';

const T = '2026-12-26'; // a Saturday
const w = (type = 'Cardio', duration = 45, mood = 4, note = '') => ({ type, duration, mood, loggedHour: 9, note });
const make = (days = {}, extra = {}) => {
  const s = c.cleanState(extra);
  for (const [iso, e] of Object.entries(days)) c.setDay(s, iso, typeof e === 'string' ? { kind: e } : { kind: 'workout', ...e });
  return s;
};

test('old saved data opens unchanged', () => {
  const old = { theme: 'light', weeklyGoal: 4, soundEnabled: false, cloud: { projectId: 'p', syncKey: 'k' }, workouts: { '2026-12-01': { date: '2026-12-01', ...w() } }, breakDays: { '2026-12-02': true }, skipDays: { '2026-12-03': true }, quoteQueues: { workout: [1] } };
  const s = c.cleanState(JSON.parse(JSON.stringify(old)));
  for (const k of ['theme', 'weeklyGoal', 'soundEnabled', 'workouts', 'breakDays', 'skipDays', 'quoteQueues']) assert.deepEqual(s[k], old[k]);
  assert.equal(s.cloud.projectId, 'p');
  assert.deepEqual(c.allDates(c.cleanState(null)), []);
});

test('streaks: rest keeps it, skip and blanks end it, today is not required yet', () => {
  const s = make({ '2026-12-20': w(), '2026-12-22': w(), '2026-12-23': 'break', '2026-12-24': w(), '2026-12-25': w() });
  assert.equal(c.currentStreak(s, T), 4);
  c.setDay(s, T, { kind: 'workout', ...w() });
  assert.equal(c.currentStreak(s, T), 5);
  c.setDay(s, '2026-12-24', { kind: 'skip' });
  assert.equal(c.currentStreak(s, T), 2);
  assert.equal(c.bestStreak(s), 2);
});

test('the week and goal weeks', () => {
  const s = make({ '2026-12-21': w(), '2026-12-22': w(), '2026-12-15': w(), '2026-12-16': w(), '2026-12-17': w() }, { weeklyGoal: 3 });
  const wk = c.thisWeek(s, T);
  assert.deepEqual([wk.monday, wk.sessions, wk.toGo, wk.daysLeft, wk.possible], ['2026-12-21', 2, 1, 2, true]);
  assert.equal(c.goalWeeks(s, T), 1, 'an unfinished week does not break the run');
  c.setDay(s, T, { kind: 'workout', ...w() });
  assert.equal(c.goalWeeks(s, T), 2);
});

test('log sheet starts from your usual', () => {
  const s = make({ '2026-12-05': w('LowerBody', 60), '2026-12-12': w('LowerBody', 70), '2026-12-19': w('LowerBody', 65), '2026-12-25': w('Cardio', 30) });
  assert.deepEqual(c.suggest(s, T), { type: 'LowerBody', duration: 65 });
  assert.deepEqual(c.suggest(s, '2026-12-27'), { type: 'Cardio', duration: 30 });
  assert.deepEqual(c.suggest(make(), T), { type: 'Home Workout', duration: 45 });
});

test('analysis: bars, weekdays, findings', () => {
  const s = make();
  for (let i = 1; i <= 83; i++) {
    const iso = c.addDays(T, -i);
    const day = c.weekdayIndex(iso);
    if (day === 6 || (i > 28 && day > 2)) continue;
    c.setDay(s, iso, { kind: 'workout', ...(day % 2 ? w('Cardio', 30, 5) : w('Upperbody', 50, 3)) });
  }
  const bars = c.chartBars(s, T, 'weeks');
  assert.equal(bars.length, 12);
  assert.equal(bars.at(-1).sessions, 5);
  assert.equal(c.chartBars(s, T, 'months').at(-1).from, '2026-12-01');
  assert.equal(c.chartBars(s, '2027-01-03', 'months')[0].from, '2026-02-01');
  const f = c.findings(s, T, c.addDays(T, -83));
  assert.equal(f.length, 3);
  assert.equal(f[0].kind, 'up');
  assert.match(f.find((x) => x.kind === 'mood').title, /cardio/);
  assert.match(f.find((x) => x.kind === 'day').text, /Sunday is the weakest at 0%/);
  assert.deepEqual(c.findings(make({ '2026-12-25': w() }), T, '2026-10-01'), [], 'no claims from one workout');
  assert.equal(c.byWeekday(s, '2026-12-20', T)[5].total, 0, 'an unlogged today is not a miss');
});

test('made-up starter workouts are found; real and edited ones are not', () => {
  const s = make({}, c.sampleHistory('2026-12-21'));
  const made = c.allDates(s).length;
  assert.equal(c.findSamples(s).length, made);
  c.setDay(s, '2026-12-22', { kind: 'workout', ...w() });
  c.setDay(s, '2026-12-20', { kind: 'workout', ...s.workouts['2026-12-20'], duration: 40 });
  assert.equal(c.findSamples(s).length, made - 1);
  assert.ok(!c.findSamples(s).includes('2026-12-22'));
  assert.deepEqual(c.findSamples(make({ '2026-12-25': w() })), []);
});

// ---------- sync ----------
function fakeCloud(days = {}, uid = 'me') {
  const db = make(days);
  return {
    uid, db, offline: false, writes: 0, onRead: null,
    async read() {
      if (this.offline) throw new Error('offline');
      const snap = structuredClone({ workouts: db.workouts, breakDays: db.breakDays, skipDays: db.skipDays, prefs: null });
      await this.onRead?.();
      return snap;
    },
    async write(items) {
      if (this.offline) throw new Error('offline');
      await this.onWrite?.();
      this.writes += items.length;
      for (const { iso, entry } of items) c.setDay(db, iso, entry);
    },
    async writePrefs() {},
  };
}
const phone = (s, backend, more = {}) => createSync({ backend, state: () => s, save() {}, ...more });
const log = (s, iso, e) => { c.setDay(s, iso, e); s.sync.pending[iso] = Math.random(); };

test('sync: an entry logged offline survives the next open', async () => {
  const cloud = fakeCloud({ '2026-12-24': w() });
  const s = make();
  const sync = phone(s, cloud);
  await sync.full();
  cloud.offline = true;
  log(s, '2026-12-25', { kind: 'workout', ...w('LowerBody') });
  assert.equal(await sync.changes(), false);
  assert.equal(await sync.full(), false);
  assert.ok(s.workouts['2026-12-25']);
  cloud.offline = false;
  await sync.full();
  assert.equal(cloud.db.workouts['2026-12-25'].type, 'LowerBody');
  assert.deepEqual(s.sync.pending, {});
});

test('sync: deletes travel both ways; an emptied cloud never wipes the phone', async () => {
  const cloud = fakeCloud({ '2026-12-23': w(), '2026-12-24': w(), '2026-12-25': 'break' });
  const s = make();
  const sync = phone(s, cloud);
  await sync.full();
  log(s, '2026-12-24', null);
  await sync.changes();
  assert.equal(c.getDay(cloud.db, '2026-12-24'), null);
  c.setDay(cloud.db, '2026-12-25', null);
  await sync.full();
  assert.deepEqual(c.allDates(s), ['2026-12-23']);
  c.setDay(cloud.db, '2026-12-23', null);
  await sync.full();
  assert.deepEqual(c.allDates(s), ['2026-12-23']);
});

test('sync: first sign-in keeps phone entries and holds back made-up ones', async () => {
  const cloud = fakeCloud({ '2026-12-25': w() });
  const s = make({}, c.sampleHistory('2026-12-21'));
  c.setDay(s, '2026-12-22', { kind: 'workout', ...w() });
  await phone(s, cloud).full();
  assert.deepEqual(c.allDates(cloud.db), ['2026-12-22', '2026-12-25']);
  assert.ok(c.findSamples(s).length > 100);
});

test('sync: edits made while syncing are not lost', async () => {
  const cloud = fakeCloud({ '2026-12-25': w('Cardio', 30) });
  const s = make();
  const sync = phone(s, cloud);
  cloud.onRead = () => { cloud.onRead = null; log(s, '2026-12-25', { kind: 'workout', ...w('Cardio', 90) }); };
  await sync.full();
  assert.equal(cloud.db.workouts['2026-12-25'].duration, 90);
  log(s, T, { kind: 'workout', ...w('Mixed', 20) });
  cloud.onWrite = () => { cloud.onWrite = null; log(s, T, { kind: 'workout', ...w('Mixed', 25) }); };
  await sync.changes();
  assert.ok(s.sync.pending[T], 'the newer edit is still waiting');
  await sync.changes();
  assert.equal(cloud.db.workouts[T].duration, 25);
});

test('sync: a different account is announced before merging', async () => {
  const s = make({ '2026-12-01': w() });
  s.sync.uid = 'someone-else';
  let seen;
  const cloud = fakeCloud({ '2026-12-25': w() });
  await phone(s, cloud, { onAccountChange: (a, b) => { seen = [a, b]; c.setDay(s, '2026-12-01', null); s.sync = { uid: '', pending: {}, prefs: false }; } }).full();
  assert.deepEqual(seen, ['someone-else', 'me']);
  assert.deepEqual(c.allDates(cloud.db), ['2026-12-25']);
});

test('sync: clearing everything before a date also clears the cloud, and it stays cleared', async () => {
  const cloud = fakeCloud({ '2026-12-20': w(), '2026-12-21': 'break', '2026-12-22': w(), '2026-12-24': 'skip' });
  const s = make();
  const sync = phone(s, cloud);
  await sync.full();
  for (const iso of c.allDates(s)) if (iso < '2026-12-22') log(s, iso, null);
  await sync.changes();
  await sync.full();
  assert.deepEqual(c.allDates(s), ['2026-12-22', '2026-12-24']);
  assert.deepEqual(c.allDates(cloud.db), ['2026-12-22', '2026-12-24']);
});
