import { inMemoryPersistence, setPersistence, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { apiGoogleLogin } from './api';
import type { AuthUser } from '../types';

// Google authenticates the user; the CabinetOra backend issues the only application session.
export async function firebaseGoogleLogin(params: {
  loginRole: 'client' | 'support_staff';
  existingPassword?: string;
  acceptedTerms: boolean;
}): Promise<AuthUser> {
  await setPersistence(auth, inMemoryPersistence);
  try {
    const result = await signInWithPopup(auth, googleProvider);
    if (!result.user.emailVerified) throw new Error('Your Google account email must be verified.');
    const idToken = await result.user.getIdToken(true);
    return (await apiGoogleLogin({...params, idToken})).user;
  } finally {
    // Do not keep a direct Firebase client session alongside the server session.
    await signOut(auth).catch(() => {});
  }
}
