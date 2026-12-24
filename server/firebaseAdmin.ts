import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const PROJECT_ID = 'cabinetora-4849c';
const DATABASE_ID = 'ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5';

const existingApp = getApps().find((app) => app.name === 'cabinetora-server');

const adminApp = existingApp ?? initializeApp(
  {
    credential: applicationDefault(),
    projectId: PROJECT_ID,
  },
  'cabinetora-server',
);

export const adminAuth = getAuth(adminApp);
export const adminDb = getFirestore(adminApp, DATABASE_ID);

export const FIREBASE_PROJECT_ID = PROJECT_ID;
export const FIRESTORE_DATABASE_ID = DATABASE_ID;
