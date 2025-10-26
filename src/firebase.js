import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

async function loadFirebaseConfig() {
  try {
    // If running in the browser, fetch the config via HTTP (served from /public)
    if (typeof window !== 'undefined') {
      const response = await fetch('/firebase-config.json');
      if (!response.ok) {
        console.warn('Could not fetch /firebase-config.json from client:', response.status);
        return null;
      }
      const config = await response.json();
      const app = initializeApp(config);
      return getFirestore(app);
    }

    // Server-side: read the file from disk (public/firebase-config.json)
    const fs = await import('fs/promises');
    const path = await import('path');
    const root = process.cwd();
    const filePath = path.join(root, 'public', 'firebase-config.json');
    try {
      const txt = await fs.readFile(filePath, 'utf8');
      const config = JSON.parse(txt);
      const app = initializeApp(config);
      return getFirestore(app);
    } catch (err) {
      console.warn('Could not read firebase-config.json on server:', err.message);
      return null;
    }
  } catch (e) {
    console.error('loadFirebaseConfig error:', e);
    return null;
  }
}

export default loadFirebaseConfig;
