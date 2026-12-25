import { signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { apiGoogleLogin } from './api';
import type { AuthUser } from '../types';

function deadline<T>(task: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    task.then(value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); });
  });
}

let popupInProgress = false;

// Google proves identity; the backend still verifies the token, role, and device.
// Firebase Auth is initialized with memory-only persistence before the click.
export async function firebaseGoogleLogin(params: {
  loginRole: 'client' | 'support_staff';
  existingPassword?: string;
  acceptedTerms: boolean;
}): Promise<AuthUser> {
  if (popupInProgress) {
    throw new Error('The previous Google sign-in is still open. Close it or restart this app and try again. You can also sign in with email and password.');
  }
  popupInProgress = true;
  let popup: ReturnType<typeof signInWithPopup> | undefined;
  try {
    // Start directly in the tap handler, without an asynchronous persistence change first.
    popup = signInWithPopup(auth, googleProvider);
    const result = await deadline(popup, 90_000,
      'Google sign-in did not return to CabinetOra. Close the Google window and reopen the app, or sign in with email and password.');
    if (!result.user.emailVerified) throw new Error('Your Google account email must be verified.');
    const idToken = await deadline(result.user.getIdToken(true), 20_000,
      'Google signed in but did not provide a verification token. Please try again.');
    return (await apiGoogleLogin({...params, idToken})).user;
  } catch (err) {
    const code = (err as {code?: string})?.code;
    if (code === 'auth/popup-blocked') {
      throw new Error('Google sign-in popup was blocked. Tap Continue with Google again. If the installed app still blocks the popup, use email and password while we resolve this.');
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in was cancelled. Please try again.');
    }
    throw err;
  } finally {
    // If a timed-out popup resolves later, only discard its Firebase session.
    // Never send a late result to the CabinetOra backend or activate a new app session.
    if (popup) {
      void popup.then(() => undefined, () => undefined)
        .then(() => signOut(auth)).catch(() => {})
        .finally(() => { popupInProgress = false; });
    } else {
      popupInProgress = false;
    }
  }
}
