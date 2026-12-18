import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

// QA only: with FIREBASE_AUTH_EMULATOR_HOST set, firebase-admin verifies tokens from the
// local Auth emulator instead of Google. No service account is needed or read. Never
// allowed in production, where an emulator token would otherwise be accepted.
const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (emulator && process.env.NODE_ENV === 'production') {
  throw new Error('FIREBASE_AUTH_EMULATOR_HOST must not be set in production');
}

if (!getApps().length) {
  if (emulator) {
    initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID || 'demo-mulegraph' });
  } else {
    const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64
      ? JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8'))
      : require(path.resolve(__dirname, '../../config/serviceAccountKey.json'));
    initializeApp({ credential: cert(serviceAccount) });
  }
}

export const adminAuth = getAuth();
/** A function, so nothing connects to FCM until the first push. */
export const adminMessaging = () => getMessaging();
