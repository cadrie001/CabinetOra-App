import { Capacitor } from '@capacitor/core';

const DB_NAME = 'builtInSecurityDeviceDB';
const STORE_NAME = 'device_keys';
const RECORD_KEY = 'primary_device_identity';

export interface DeviceIdentityPayload {
  installationId: string;
  deviceName: string;
  platform: string;
  publicKeyJwk: JsonWebKey | null;
}

let cachedIdentity: DeviceIdentityPayload | null = null;
let pendingIdentity: Promise<DeviceIdentityPayload> | null = null;
const FALLBACK_KEY = 'builtin_device_install_id';
function storageError(): Error {
  return new Error('CabinetOra could not access stable device storage. Close and reopen the app, then try again. Do not uninstall or clear app data.');
}
function bounded<T>(task: Promise<T>, ms = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(storageError()), ms);
    task.then(value => { clearTimeout(timer); resolve(value); },
      err => { clearTimeout(timer); reject(err); });
  });
}

function detectDeviceName(): { deviceName: string; platform: string } {
  if (Capacitor.isNativePlatform()) {
    const capPlatform = Capacitor.getPlatform();
    if (capPlatform === 'android') {
      return { deviceName: 'CABINETORA Android App', platform: 'capacitor-android' };
    }
    if (capPlatform === 'ios') {
      return { deviceName: 'CABINETORA iOS App', platform: 'capacitor-ios' };
    }
    return { deviceName: `CABINETORA Mobile (${capPlatform})`, platform: `capacitor-${capPlatform}` };
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isStandalone =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;

  let browser = 'Browser';
  if (ua.includes('Edg/')) browser = 'Edge';
  else if (ua.includes('Chrome/')) browser = 'Chrome';
  else if (ua.includes('Firefox/')) browser = 'Firefox';
  else if (ua.includes('Safari/') && !ua.includes('Chrome')) browser = 'Safari';

  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  const platform = isStandalone ? `pwa-${os.toLowerCase()}` : `web-${os.toLowerCase()}`;
  return {
    deviceName: `${browser} on ${os}${isStandalone ? ' (PWA)' : ''}`,
    platform,
  };
}

function readLocalFallbackId(): string | null {
  try {
    return localStorage.getItem(FALLBACK_KEY) || null;
  } catch {
    return null;
  }
}
function saveLocalFallbackId(id: string): boolean {
  try {
    localStorage.setItem(FALLBACK_KEY, id);
    return localStorage.getItem(FALLBACK_KEY) === id;
  } catch {
    return false;
  }
}

async function generateDeviceKeyPair(): Promise<{
  publicKeyJwk: JsonWebKey | null;
  privateKey: CryptoKey | null;
}> {
  try {
    if (!window.crypto?.subtle) return { publicKeyJwk: null, privateKey: null };
    const pair = await window.crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign', 'verify'],
    );
    const publicKeyJwk = await window.crypto.subtle.exportKey('jwk', pair.publicKey);
    return { publicKeyJwk, privateKey: pair.privateKey };
  } catch {
    return { publicKeyJwk: null, privateKey: null };
  }
}

function openDeviceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(storageError());
    };
    const timer = setTimeout(fail, 5000);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => {
      if (settled) { req.result.close(); return; }
      settled = true;
      clearTimeout(timer);
      resolve(req.result);
    };
    req.onerror = fail;
    req.onblocked = fail;
  });
}

async function resolveDeviceIdentity(): Promise<DeviceIdentityPayload> {
  const { deviceName, platform } = detectDeviceName();
  let fallbackId = readLocalFallbackId();
  let db: IDBDatabase | undefined;
  try {
    db = await openDeviceDb();
    const handle = db;
    const existing = await bounded(new Promise<{
      installationId: string;
      publicKeyJwk: JsonWebKey | null;
    } | null>((resolve, reject) => {
      const tx = handle.transaction(STORE_NAME, 'readonly');
      const getReq = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      getReq.onsuccess = () => resolve(getReq.result ?? null);
      getReq.onerror = () => reject(storageError());
      tx.onabort = () => reject(storageError());
    }));

    if (existing?.installationId) {
      // Keep the original installation ID; sync the backup, never rotate it.
      saveLocalFallbackId(existing.installationId);
      return { installationId: existing.installationId, deviceName, platform,
        publicKeyJwk: existing.publicKeyJwk ?? null };
    }
    if (existing) throw storageError();

    // It is safe to initialize a new identity only after a successful empty read.
    const installationId = fallbackId || `inst_${crypto.randomUUID()}`;
    if (saveLocalFallbackId(installationId)) fallbackId = installationId;
    const { publicKeyJwk, privateKey } = await bounded(generateDeviceKeyPair()).catch(
      () => ({ publicKeyJwk: null, privateKey: null }),
    );
    let stored = false;
    try {
      await bounded(new Promise<void>((resolve, reject) => {
        const tx = handle.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({ installationId, publicKeyJwk, privateKey }, RECORD_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(storageError());
        tx.onabort = () => reject(storageError());
      }));
      stored = true;
    } catch {
      // A stable existing local-storage backup is sufficient for this installation.
    }
    if (!stored && fallbackId !== installationId) throw storageError();
    return { installationId, deviceName, platform, publicKeyJwk: stored ? publicKeyJwk : null };
  } catch {
    // Never mint an ephemeral new ID just because existing storage could not be read.
    if (fallbackId) return { installationId: fallbackId, deviceName, platform, publicKeyJwk: null };
    throw storageError();
  } finally {
    db?.close();
  }
}

export function getDeviceIdentityPayload(): Promise<DeviceIdentityPayload> {
  if (cachedIdentity) return Promise.resolve(cachedIdentity);
  if (!pendingIdentity) {
    // Concurrent API calls and the auth-page initialization share one identity.
    pendingIdentity = resolveDeviceIdentity()
      .then(identity => { cachedIdentity = identity; return identity; })
      .finally(() => { pendingIdentity = null; });
  }
  return pendingIdentity;
}
