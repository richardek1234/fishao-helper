// Ukladanie profilov: bez prihlásenia localStorage, po prihlásení cez Google Firestore
// (dokument users/{uid}, čitateľný a zapisovateľný len svojím vlastníkom).
import { firebaseConfig } from './firebase-config.js';

const KEY = 'fishao-helper:v1';
const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';
const valid = (s) => (s && Array.isArray(s.profiles) && s.profiles.length ? s : null);

// Vývojárska skratka: na localhoste vypne http://localhost:4747/?offline prihlasovanie.
const devOffline = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('offline');
export const cloudEnabled = !!firebaseConfig && !devOffline;
let fb = null;
let user = null;

export async function loadLocal() {
  try {
    const s = valid(JSON.parse(localStorage.getItem(KEY)));
    if (s) return s;
  } catch {}
  try {
    // existuje len na lokálnom serveri (data/profiles.json) – prvotné naplnenie fishdexu
    const r = await fetch('local-seed.json');
    if (r.ok) return valid(await r.json());
  } catch {}
  return null;
}

export function saveLocal(store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {}
}

/** Spustí Firebase a volá onUser(user | null) pri každej zmene prihlásenia. */
export async function initAuth(onUser) {
  if (!cloudEnabled) return;
  const [app, auth, fs] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const a = app.initializeApp(firebaseConfig);
  fb = { auth, fs, authInst: auth.getAuth(a), db: fs.getFirestore(a) };
  auth.onAuthStateChanged(fb.authInst, (u) => {
    user = u;
    onUser(u);
  });
}

export const signIn = () => fb.auth.signInWithPopup(fb.authInst, new fb.auth.GoogleAuthProvider());
export const signOut = () => fb.auth.signOut(fb.authInst);

const userDoc = () => fb.fs.doc(fb.db, 'users', user.uid);

export async function loadCloud() {
  const snap = await fb.fs.getDoc(userDoc());
  if (!snap.exists()) return null;
  try {
    return valid(JSON.parse(snap.data().json));
  } catch {
    return null;
  }
}

export async function saveCloud(store) {
  await fb.fs.setDoc(userDoc(), { json: JSON.stringify(store), updatedAt: fb.fs.serverTimestamp() });
}
