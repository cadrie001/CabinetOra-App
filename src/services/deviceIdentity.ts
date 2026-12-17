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

function readLocalFallbackId(): string {
  try {
    const key = 'builtin_device_install_id';
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const created = `inst_${crypto.randomUUID()}`;
    localStorage.setItem(key, created);
    return created;
  } catch {
    return `inst_${crypto.randomUUID()}`;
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
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getDeviceIdentityPayload(): Promise<DeviceIdentityPayload> {
  if (cachedIdentity) return cachedIdentity;
  const { deviceName, platform } = detectDeviceName();

  try {
    const db = await openDeviceDb();
    const existing = await new Promise<{
      installationId: string;
      publicKeyJwk: JsonWebKey | null;
    } | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const getReq = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      getReq.onsuccess = () => resolve(getReq.result ?? null);
      getReq.onerror = () => resolve(null);
    });

    if (existing?.installationId) {
      cachedIdentity = {
        installationId: existing.installationId,
        deviceName,
        platform,
        publicKeyJwk: existing.publicKeyJwk ?? null,
      };
      return cachedIdentity;
    }

    const installationId = readLocalFallbackId();
    const { publicKeyJwk, privateKey } = await generateDeviceKeyPair();

    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(
        { installationId, publicKeyJwk, privateKey },
        RECORD_KEY,
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });

    cachedIdentity = { installationId, deviceName, platform, publicKeyJwk };
    return cachedIdentity;
  } catch {
    cachedIdentity = {
      installationId: readLocalFallbackId(),
      deviceName,
      platform,
      publicKeyJwk: null,
    };
    return cachedIdentity;
  }
}
