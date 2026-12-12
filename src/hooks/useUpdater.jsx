import { createContext, useState, useEffect, useCallback, useRef } from 'react';
import { isTauriRuntime } from './useWindowControls';

const STARTUP_DELAY = 3_000;

export const UpdaterContext = createContext(null);

export function useUpdater() {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const checkedOnce = useRef(false);
  const busy = useRef(false);

  const checkForUpdate = useCallback(async ({ notify = false } = {}) => {
    if (!isTauriRuntime() || busy.current) return;
    checkedOnce.current = true;
    busy.current = true;
    setUpdateInfo(null);
    setStatus('checking');
    setErrorMsg('');
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const update = await check({ timeout: 15_000 });
      if (update) {
        setUpdateInfo({ update, notify });
        setStatus('available');
      } else {
        setStatus('current');
      }
    } catch (err) {
      console.error('[Updater] check failed:', err);
      setStatus('error');
      setErrorMsg('Sürüm kontrol edilemedi.');
    } finally {
      busy.current = false;
    }
  }, []);

  const installUpdate = useCallback(async () => {
    if (!updateInfo || busy.current) return;
    busy.current = true;
    setErrorMsg('');
    try {
      setStatus('downloading');
      setProgress(null);
      let total = 0;
      let downloaded = 0;
      await updateInfo.update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? 0;
          if (total > 0) setProgress(0);
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          if (total > 0) setProgress(Math.min(99, Math.floor(downloaded / total * 100)));
        } else if (event.event === 'Finished') {
          setProgress(100);
        }
      });

      // Windows kurucusu uygulamayı zaten kapatır. Diğer platformlarda yeniden başlat.
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (err) {
      console.error('[Updater] install failed:', err);
      setStatus('error');
      setErrorMsg('Güncelleme yüklenemedi.');
    } finally {
      busy.current = false;
    }
  }, [updateInfo]);

  const dismiss = useCallback(() => {
    if (busy.current) return;
    setUpdateInfo(null);
    setStatus('idle');
    setErrorMsg('');
  }, []);

  useEffect(() => {
    if (!isTauriRuntime() || checkedOnce.current) return;
    const timer = setTimeout(() => {
      if (!checkedOnce.current) checkForUpdate({ notify: true });
    }, STARTUP_DELAY);
    return () => clearTimeout(timer);
  }, [checkForUpdate]);

  useEffect(() => {
    if (!updateInfo) return;
    return () => {
      updateInfo.update.close().catch((err) => console.warn('[Updater] close failed:', err));
    };
  }, [updateInfo]);

  return {
    updateInfo: updateInfo?.update,
    showNotification: updateInfo?.notify || status === 'downloading' || (updateInfo && status === 'error'),
    status, progress, errorMsg, checkForUpdate, installUpdate, dismiss,
  };
}
