import React, { useState, useEffect, useCallback } from 'react';
import '../styles/welcome.css';
import { VersionService } from '../services/VersionService';
import packageJson from '../../package.json';

const DOWNLOAD_URL = import.meta.env.VITE_VERSION_LINK;

const isTauriRuntime = () =>
  typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__);

function compareVersions(v1, v2) {
  const p1 = String(v1 || '').replace(/^v/, '').split('.').map(Number);
  const p2 = String(v2 || '').replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
    const num1 = p1[i] || 0;
    const num2 = p2[i] || 0;
    if (num1 > num2) return 1;
    if (num1 < num2) return -1;
  }
  return 0;
}

function WelcomePage() {
  const [latestRelease, setLatestRelease] = useState(null);
  const [loadingLatest, setLoadingLatest] = useState(true);
  const [currentAppVersion, setCurrentAppVersion] = useState(packageJson.version || '1.4.3');
  const [checkStatus, setCheckStatus] = useState('idle'); // 'idle' | 'checking' | 'up-to-date' | 'update-available' | 'error'
  const [checkMessage, setCheckMessage] = useState('');
  const [tauriUpdate, setTauriUpdate] = useState(null);
  const [installing, setInstalling] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const fetchLatestVersion = useCallback(async () => {
    setLoadingLatest(true);
    const data = await VersionService.getLatestRelease('windows-x86_64');
    if (data) {
      setLatestRelease(data);
    }
    setLoadingLatest(false);
    return data;
  }, []);

  useEffect(() => {
    fetchLatestVersion();

    if (isTauriRuntime()) {
      import('@tauri-apps/api/app')
        .then(({ getVersion }) => getVersion())
        .then((ver) => {
          if (ver) setCurrentAppVersion(ver);
        })
        .catch(() => {});
    }
  }, [fetchLatestVersion]);

  const handleManualCheck = async () => {
    if (checkStatus === 'checking' || installing) return;

    setCheckStatus('checking');
    setCheckMessage('Güncellemeler denetleniyor...');
    setTauriUpdate(null);

    const serverData = await fetchLatestVersion();

    if (isTauriRuntime()) {
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const update = await check();
        if (update?.available) {
          setTauriUpdate(update);
          setCheckStatus('update-available');
          setCheckMessage(`Yeni sürüm mevcut: v${update.version}`);
        } else {
          setTauriUpdate(null);
          setCheckStatus('up-to-date');
          setCheckMessage(`Voxify güncel (v${currentAppVersion})`);
        }
      } catch (err) {
        console.error('[WelcomePage] Tauri güncelleme hatası:', err);
        // Tauri kontrolü imza hatası vb. verirse sunucu sürümüne göre fallback kontrol yap
        if (serverData?.version && compareVersions(serverData.version, currentAppVersion) > 0) {
          setCheckStatus('update-available');
          setCheckMessage(`Yeni sürüm mevcut: v${serverData.version}`);
        } else {
          setCheckStatus('up-to-date');
          setCheckMessage(`Voxify güncel (v${currentAppVersion})`);
        }
      }
    } else {
      if (serverData?.version && compareVersions(serverData.version, currentAppVersion) > 0) {
        setCheckStatus('update-available');
        setCheckMessage(`Yeni sürüm mevcut: v${serverData.version}`);
      } else {
        setCheckStatus('up-to-date');
        setCheckMessage(`En son sürüm kullanılıyor (v${currentAppVersion})`);
      }
    }
  };

  const handleInstallTauriUpdate = async () => {
    if (!tauriUpdate) return;
    setInstalling(true);
    setDownloadProgress(0);

    try {
      let total = 0;
      let downloaded = 0;

      await tauriUpdate.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength || 0;
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          if (total > 0) {
            setDownloadProgress(Math.min(100, Math.round((downloaded / total) * 100)));
          }
        } else if (event.event === 'Finished') {
          setDownloadProgress(100);
        }
      });

      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (err) {
      console.error('[WelcomePage] Kurulum hatası:', err);
      setCheckStatus('error');
      setCheckMessage('Güncelleme yüklenemedi: ' + (err.message || String(err)));
      setInstalling(false);
    }
  };

  const targetDownloadUrl = latestRelease?.url || DOWNLOAD_URL;

  return (
    <main className="welcome-page">
      <div className="welcome-page__card">
        {/* Hero */}
        <div className="welcome-page__hero">
          <div className="welcome-page__logo-wrapper">
            <div className="welcome-page__logo-glow" />
            <img
              src="/logo.png"
              alt="Voxify Logo"
              className="welcome-page__logo"
            />
          </div>
          <h1 className="welcome-page__title">
            Welcome to <span className="welcome-page__title-accent">Voxify</span>
          </h1>
          <p className="welcome-page__subtitle">
            Arkadaşlarınla sesli ve yazılı sohbetin en kolay yolu.
            Klanını oluştur, kanallara katıl ve Voxify keyfini çıkar.
          </p>
        </div>

        {/* Download Card */}
        <div className="welcome-page__download-card">
          <div className="welcome-page__download-header">
            <h2 className="welcome-page__download-title">En güncel Voxify sürümünü indir</h2>
          </div>

          {/* Version Badge & Manual Check Row */}
          <div className="welcome-page__version-row">
            <div className="welcome-page__version-badge">
              <span className="welcome-page__version-dot" />
              <span>
                {loadingLatest
                  ? 'Son Sürüm kontrol ediliyor...'
                  : latestRelease?.version
                    ? `Son Sürüm: v${latestRelease.version}`
                    : 'Son Sürüm'}
              </span>
            </div>

            <button
              type="button"
              className={`welcome-page__check-btn ${checkStatus === 'checking' ? 'welcome-page__check-btn--loading' : ''}`}
              onClick={handleManualCheck}
              disabled={checkStatus === 'checking' || installing}
              title="Güncellemeleri şimdi denetle"
            >
              <span
                className={`material-symbols-outlined welcome-page__check-icon ${
                  checkStatus === 'checking' ? 'welcome-page__check-icon--spin' : ''
                }`}
              >
                sync
              </span>
              <span>
                {checkStatus === 'checking' ? 'Kontrol ediliyor...' : 'Sürümü Kontrol Et'}
              </span>
            </button>
          </div>

          {/* Status Alerts */}
          {checkStatus === 'up-to-date' && (
            <div className="welcome-page__status-alert welcome-page__status-alert--success">
              <span className="material-symbols-outlined">check_circle</span>
              <span>{checkMessage}</span>
            </div>
          )}

          {checkStatus === 'update-available' && (
            <div className="welcome-page__status-alert welcome-page__status-alert--info">
              <div className="welcome-page__status-alert-header">
                <span className="material-symbols-outlined">system_update</span>
                <span>{checkMessage}</span>
              </div>
              {(tauriUpdate?.body || latestRelease?.notes) && (
                <div className="welcome-page__update-notes">
                  {tauriUpdate?.body || latestRelease?.notes}
                </div>
              )}
              {isTauriRuntime() && tauriUpdate ? (
                <button
                  type="button"
                  className="welcome-page__install-btn"
                  onClick={handleInstallTauriUpdate}
                  disabled={installing}
                >
                  <span className="material-symbols-outlined">download</span>
                  <span>
                    {installing
                      ? `İndiriliyor (%${downloadProgress})`
                      : 'Şimdi Güncelle ve Yeniden Başlat'}
                  </span>
                </button>
              ) : (
                targetDownloadUrl && (
                  <a
                    href={targetDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="welcome-page__install-btn"
                  >
                    <span className="material-symbols-outlined">download</span>
                    <span>Yeni Sürümü İndir</span>
                  </a>
                )
              )}
            </div>
          )}

          {checkStatus === 'error' && (
            <div className="welcome-page__status-alert welcome-page__status-alert--error">
              <span className="material-symbols-outlined">error</span>
              <span>{checkMessage}</span>
            </div>
          )}

          {/* Platform Info */}
          <div className="welcome-page__platform-info">
            <span className="welcome-page__platform-tag">
              <span className="material-symbols-outlined">desktop_windows</span>
              Windows 10/11
            </span>
            <span className="welcome-page__platform-tag">
              <span className="material-symbols-outlined">folder_zip</span>
              ~11 MB
            </span>
            <span className="welcome-page__platform-tag">
              <span className="material-symbols-outlined">verified</span>
              Verileriniz Güvende
            </span>
          </div>

          {/* Download Button */}
          {targetDownloadUrl && (
            <a
              href={targetDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="welcome-page__download-btn"
              id="download-btn"
            >
              <span className="material-symbols-outlined">download</span>
              <span>
                {latestRelease?.version
                  ? `Voxify v${latestRelease.version}'ı İndir`
                  : "Voxify'ı İndir"}
              </span>
            </a>
          )}
        </div>

        {/* Features */}
        <div className="welcome-page__features">
          <div className="welcome-page__feature">
            <span className="material-symbols-outlined welcome-page__feature-icon">
              headphones
            </span>
            <span className="welcome-page__feature-label">Sesli Sohbet</span>
          </div>
          <div className="welcome-page__feature">
            <span className="material-symbols-outlined welcome-page__feature-icon">
              screen_share
            </span>
            <span className="welcome-page__feature-label">Ekran Paylaşımı</span>
          </div>
          <div className="welcome-page__feature">
            <span className="material-symbols-outlined welcome-page__feature-icon">
              chat
            </span>
            <span className="welcome-page__feature-label">Anlık Mesajlar</span>
          </div>
        </div>

        {/* Hint */}
        <div className="welcome-page__hint">
          <span className="material-symbols-outlined">arrow_back</span>
          <span>Başlamak için soldaki listeden bir klan seç</span>
        </div>
      </div>
    </main>
  );
}

export default WelcomePage;
