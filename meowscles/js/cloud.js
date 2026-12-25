import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  collection, doc, getDocFromServer, getDocsFromServer, getFirestore, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';
import { cleanState } from './core.js';

// Field names and limits here must match firestore.rules.
const BATCH = 150;

export async function connect(onUser) {
  const res = await fetch('/firebase-applet-config.json');
  if (!res.ok) throw new Error(`Firebase config: HTTP ${res.status}`);
  const cfg = await res.json();
  const app = initializeApp(cfg);
  const auth = getAuth(app);
  const db = getFirestore(app, cfg.firestoreDatabaseId);
  onAuthStateChanged(auth, (user) => onUser(user, user ? backendFor(db, user) : null));
  return {
    signIn: () => signInWithPopup(auth, new GoogleAuthProvider()),
    signOut: () => signOut(auth),
  };
}

function backendFor(db, user) {
  const uid = user.uid;
  const profile = doc(db, 'users', uid);
  const workout = (iso) => doc(db, 'users', uid, 'workouts', iso);
  const flag = (iso) => doc(db, 'users', uid, 'dayFlags', iso);
  const mine = (name) => query(collection(db, 'users', uid, name), where('ownerId', '==', uid));
  let profileReady = false;

  async function ensureProfile(prefs) {
    if (profileReady) return;
    const snap = await getDocFromServer(profile);
    if (!snap.exists()) {
      const data = {
        ownerId: uid,
        displayName: String(user.displayName || 'Meowscles User').trim().slice(0, 100),
        email: String(user.email || '').trim().slice(0, 254),
        weeklyGoal: 5, theme: 'dark', soundEnabled: true, ...prefs,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      };
      if (user.photoURL && user.photoURL.length <= 500) data.photoURL = user.photoURL;
      await setDoc(profile, data);
    }
    profileReady = true;
  }

  return {
    uid,
    async read() {
      const [p, workouts, flags] = await Promise.all([getDocFromServer(profile), getDocsFromServer(mine('workouts')), getDocsFromServer(mine('dayFlags'))]);
      const raw = { workouts: {}, breakDays: {}, skipDays: {} };
      workouts.forEach((d) => (raw.workouts[d.id] = d.data()));
      flags.forEach((d) => (raw[d.data().kind === 'break' ? 'breakDays' : 'skipDays'][d.id] = true));
      const out = cleanState(raw);
      profileReady = p.exists();
      const prefs = p.exists() ? cleanState(p.data()) : null;
      return {
        workouts: out.workouts, breakDays: out.breakDays, skipDays: out.skipDays,
        prefs: prefs && { theme: prefs.theme, weeklyGoal: prefs.weeklyGoal, soundEnabled: prefs.soundEnabled },
      };
    },
    async write(items, known) {
      await ensureProfile();
      let have = known;
      if (!have) {
        have = { workouts: new Set(), flags: new Set() };
        await Promise.all(items.flatMap(({ iso }) => [
          getDocFromServer(workout(iso)).then((d) => d.exists() && have.workouts.add(iso)),
          getDocFromServer(flag(iso)).then((d) => d.exists() && have.flags.add(iso)),
        ]));
      }
      for (let i = 0; i < items.length; i += BATCH) {
        const batch = writeBatch(db);
        for (const { iso, entry } of items.slice(i, i + BATCH)) {
          const now = serverTimestamp();
          const isWorkout = entry?.kind === 'workout';
          if (isWorkout) {
            const { type, duration, mood, loggedHour, note } = entry;
            const fields = { type, duration, mood, loggedHour, note, updatedAt: now };
            if (have.workouts.has(iso)) batch.update(workout(iso), fields);
            else batch.set(workout(iso), { ownerId: uid, date: iso, ...fields, createdAt: now });
          } else if (have.workouts.has(iso)) batch.delete(workout(iso));
          if (entry && !isWorkout) {
            if (have.flags.has(iso)) batch.update(flag(iso), { kind: entry.kind, updatedAt: now });
            else batch.set(flag(iso), { ownerId: uid, date: iso, kind: entry.kind, createdAt: now, updatedAt: now });
          } else if (have.flags.has(iso)) batch.delete(flag(iso));
        }
        await batch.commit();
      }
    },
    async writePrefs(prefs) {
      await ensureProfile(prefs);
      await updateDoc(profile, { ...prefs, updatedAt: serverTimestamp() });
    },
  };
}
