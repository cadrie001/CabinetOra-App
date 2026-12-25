import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, initializeAuth, inMemoryPersistence, browserPopupRedirectResolver } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

// The web SDK is used for identity verification only. Firestore is server-only.
if (firebaseConfig.projectId !== 'cabinetora-4849c') {
  throw new Error('CabinetOra Firebase authentication is configured for the wrong project.');
}
const app = initializeApp(firebaseConfig);
// Prepare the popup resolver on page load. Do not await persistence in a click handler.
export const auth = initializeAuth(app, {
  persistence: inMemoryPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
});
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
