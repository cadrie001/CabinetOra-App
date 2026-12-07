import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        title="Install CABINETORA for offline use"
      >
        <Download className="w-3.5 h-3.5 text-[#F36C0B]" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] text-xs font-medium text-[#172B45] dark:text-slate-200 hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#F36C0B]" />
          <span>Install</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111C2E] border border-[#E2E8F0] dark:border-[#1E2E47] p-5 shadow-xl">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-base font-semibold text-[#082D5B] dark:text-white">
                  Install CABINETORA
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-2 rounded-lg text-[#64748B] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                <br />
                2. Scroll down and select <strong>Add to Home Screen</strong>.
                <br />
                3. Open from your home screen to work 100% offline.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[44px] rounded-xl bg-[#082D5B] text-white text-sm font-semibold"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="shrink-0 w-full bg-[#082D5B] text-white px-3 py-1.5 text-xs font-medium flex items-center justify-center gap-2 border-b border-[#F36C0B] no-print">
      <WifiOff className="w-3.5 h-3.5 text-[#F36C0B] shrink-0" />
      <span className="truncate">Offline mode · All CABINETORA changes saved locally</span>
    </div>
  );
};
