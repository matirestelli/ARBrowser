// Firebase client initialization using modular SDK via dynamic ESM imports.
// This file will attempt to load /firebase-config.json at runtime. If not present, edit this file and replace the placeholder config.
;(async function initFirebaseModular() {
  let config = null;
  try {
    const res = await fetch('/firebase-config.json');
    if (res.ok) {
      config = await res.json();
      console.log('Loaded firebase-config.json');
    }
  } catch (e) {
    // ignore
  }

  // Fallback placeholder (must be replaced if no json provided)
  if (!config) {
    config = {
      apiKey: "REPLACE_ME",
      authDomain: "REPLACE_ME",
      projectId: "REPLACE_ME",
      storageBucket: "REPLACE_ME",
      messagingSenderId: "REPLACE_ME",
      appId: "REPLACE_ME",
    };
    console.warn('No /firebase-config.json found — using placeholder config. Replace with your Firebase config.');
  }

  try {
    const { initializeApp } = await import('https://www.gstatic.com/firebasejs/9.22.2/firebase-app.js');
    const {
      getFirestore,
      collection,
      addDoc,
      query,
      where,
      getDocs,
      onSnapshot
    } = await import('https://www.gstatic.com/firebasejs/9.22.2/firebase-firestore.js');

    const app = initializeApp(config);
    const db = getFirestore(app);
    window.db = db;
    window._firebaseReady = true;

    // Placements helper using modular functions
    window.Placements = {
      async save(placement) {
        const col = collection(db, 'placements');
        const docRef = await addDoc(col, placement);
        return { id: docRef.id };
      },
      async fetchByMarker(markerId) {
        const col = collection(db, 'placements');
        const q = query(col, where('markerId', '==', markerId));
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
      },
      onMarkerChanges(markerId, cb) {
        const col = collection(db, 'placements');
        const q = query(col, where('markerId', '==', markerId));
        return onSnapshot(q, (snap) => {
          const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          cb(items);
        });
      }
    };

    console.log('Firebase initialized (modular)');
  } catch (e) {
    console.error('Firebase init error', e);
    window._firebaseReady = false;
  }
})();

// Export a small helper to wait until firebase is ready
window.waitForFirebase = async function waitForFirebase(timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (window._firebaseReady) return true;
    await new Promise(r => setTimeout(r, 100));
  }
  return !!window._firebaseReady;
};
