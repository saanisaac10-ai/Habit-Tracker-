import { allDates, findSamples, getDay, planMerge, setDay } from './core.js';

/**
 * Keeps this phone and the cloud the same. Every change is marked `pending` and saved on the phone first; the mark
 * is only cleared once the cloud has confirmed it, so nothing logged offline can be lost or overwritten.
 */
export function createSync({ backend, state, save, onStatus = () => {}, onAccountChange = () => {} }) {
  let queue = Promise.resolve();
  const inOrder = (job) => (queue = queue.then(job, job));

  async function upload(dates, known) {
    const s = state();
    const batch = dates.map((iso) => ({ iso, mark: s.sync.pending[iso], entry: getDay(s, iso) }));
    if (!batch.length) return;
    await backend.write(batch.map(({ iso, entry }) => ({ iso, entry })), known);
    for (const { iso, mark } of batch) if (s.sync.pending[iso] === mark) delete s.sync.pending[iso];
    save();
  }

  async function attempt(job) {
    onStatus('syncing');
    try {
      await job();
      onStatus('synced');
      return true;
    } catch (err) {
      console.warn('Sync will retry:', err?.code || err?.message || err);
      onStatus('waiting');
      return false;
    }
  }

  return {
    /** Read everything, merge, then upload what the cloud is missing. */
    full: () =>
      inOrder(() =>
        attempt(async () => {
          const remote = await backend.read();
          if (state().sync.uid && state().sync.uid !== backend.uid) onAccountChange(state().sync.uid, backend.uid);
          const s = state();
          const cloudEmpty = !allDates(remote).length;
          const first = s.sync.uid !== backend.uid || cloudEmpty;
          const plan = planMerge({ local: s, cloud: remote, pending: s.sync.pending, first, samples: s.samplesKept ? [] : findSamples(s) });
          for (const [iso, entry] of Object.entries(plan.days)) setDay(s, iso, entry);
          for (const iso of plan.push) s.sync.pending[iso] ||= Date.now();
          s.sync.uid = backend.uid;
          if (remote.prefs && !s.sync.prefs) Object.assign(s, remote.prefs);
          save();
          await upload(plan.push, { workouts: new Set(Object.keys(remote.workouts)), flags: new Set([...Object.keys(remote.breakDays), ...Object.keys(remote.skipDays)]) });
          if (s.sync.prefs) {
            await backend.writePrefs({ theme: s.theme, weeklyGoal: s.weeklyGoal, soundEnabled: s.soundEnabled });
            s.sync.prefs = false;
            save();
          }
        })
      ),
    /** Upload only what changed. */
    changes: () => inOrder(() => (Object.keys(state().sync.pending).length ? attempt(() => upload(Object.keys(state().sync.pending))) : true)),
  };
}
