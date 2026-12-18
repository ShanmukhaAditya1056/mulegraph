import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';

// QA only: when set (e.g. "127.0.0.1:9099"), auth goes to the Firebase Auth emulator.
const authEmulatorHost = import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST;

const firebaseConfig = authEmulatorHost && !import.meta.env.VITE_FIREBASE_API_KEY
  ? {
      apiKey: 'demo-api-key',
      authDomain: 'demo-mulegraph.firebaseapp.com',
      projectId: 'demo-mulegraph',
      appId: 'demo-app'
    }
  : {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: import.meta.env.VITE_FIREBASE_APP_ID,
      measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
    };

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

if (authEmulatorHost) {
  connectAuthEmulator(auth, 'http://' + authEmulatorHost, { disableWarnings: true });
}
