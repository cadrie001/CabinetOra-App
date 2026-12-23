import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let disposed = false;
    let removeNativeListener: (() => void) | null = null;

    if (Capacitor.isNativePlatform()) {
      void Network.getStatus()
        .then((status) => {
          if (!disposed) setIsOnline(status.connected);
        })
        .catch(() => {});

      void Network.addListener('networkStatusChange', (status) => {
        if (!disposed) setIsOnline(status.connected);
      })
        .then((handle) => {
          if (disposed) {
            void handle.remove();
          } else {
            removeNativeListener = () => {
              void handle.remove();
            };
          }
        })
        .catch(() => {});
    }

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      removeNativeListener?.();
    };
  }, []);

  return isOnline;
}
