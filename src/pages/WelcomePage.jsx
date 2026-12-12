import React, { useState, useContext, useEffect, useCallback } from 'react';
import '../styles/welcome.css';
import { UpdaterContext } from '../hooks/useUpdater';
import { isTauriRuntime } from '../hooks/useWindowControls';
import { VersionService } from '../services/VersionService';
import packageJson from '../../package.json';

const DOWNLOAD_URL = import.meta.env.VITE_VERSION_LINK;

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

function DesktopUpdateCard() {
  const { updateInfo, status, progress, errorMsg, checkForUpdate, installUpdate } = useContext(UpdaterContext);
  const checking = status === 'checking';
  const installing = status === 'downloading';

  return (
    <div className="welcome-page__download-card">
      <div className="welcome-page__version-row">
        <span className="welcome-page__version-badge" role="status">
          v{packageJson.version}{status === 'current' && ' · Güncel'}
        </span>
        <button
          type="button"
          className="welcome-page__check-btn"
          onClick={() => checkForUpdate()}
          disabled={checking || installing}
        >
          <span aria-hidden="true" className={`material-symbols-outlined welcome-page__check-icon ${checking ? 'welcome-page__check-icon--spin' : ''}`}>
            sync
          </span>
          {checking ? 'Kontrol ediliyor…' : 'Sürümü Kontrol Et'}
        </button>
      </div>
      {errorMsg && <div role="alert" className="welcome-page__status-alert welcome-page__status-alert--error">{errorMsg}</div>}
      {updateInfo && (
        <button
          type="button"
          className="welcome-page__download-btn"
          onClick={installUpdate}
          disabled={installing}
          title="Güncelle ve yeniden başlat"
        >
          <span aria-hidden="true" className="material-symbols-outlined">system_update</span>
          {installing
            ? (progress === 100 ? 'Kuruluyor…' : `Güncelleniyor… %${progress}`)
            : `Güncelle · v${updateInfo.version}`}
        </button>
      )}
    </div>
  );
}

function BrowserDownloadCard() {
  const [latestRelease, setLatestRelease] = useState(null);
  const [loadingLatest, setLoadingLatest] = useState(true);
  const currentAppVersion = packageJson.version;
  const [checkStatus, setCheckStatus] = useState('idle'); // 'idle' | 'checking' | 'up-to-date' | 'update-available' | 'error'
  const [checkMessage, setCheckMessage] = useState('');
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
  }, [fetchLatestVersion]);

  const handleManualCheck = async () => {
    if (checkStatus === 'checking') return;

    setCheckStatus('checking');
    setCheckMessage('Güncellemeler denetleniyor...');

    const serverData = await fetchLatestVersion();

    if (!serverData?.version) {
      setCheckStatus('error');
      setCheckMessage('Sürüm kontrol edilemedi. Tekrar deneyin.');
    } else if (compareVersions(serverData.version, currentAppVersion) > 0) {
      setCheckStatus('update-available');
      setCheckMessage(`Yeni sürüm mevcut: v${serverData.version}`);
    } else {
      setCheckStatus('up-to-date');
      setCheckMessage(`En son sürüm kullanılıyor (v${currentAppVersion})`);
    }
  };

  const targetDownloadUrl = latestRelease?.url || DOWNLOAD_URL;

  return (
    <div className="welcome-page__download-card">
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
          disabled={checkStatus === 'checking'}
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
          {latestRelease?.notes && (
            <div className="welcome-page__update-notes">
              {latestRelease?.notes}
            </div>
          )}
        </div>
      )}

      {checkStatus === 'error' && (
        <div className="welcome-page__status-alert welcome-page__status-alert--error">
          <span className="material-symbols-outlined">error</span>
          <span>{checkMessage}</span>
        </div>
      )}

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
  );
}

function WelcomePage() {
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
          <h1 className="welcome-page__title welcome-page__title-accent">Voxify</h1>
        </div>

        {isTauriRuntime() ? <DesktopUpdateCard /> : <BrowserDownloadCard />}

        <div className="welcome-page__hint">
          <span className="material-symbols-outlined">arrow_back</span>
          <span>Bir klan seç</span>
        </div>
      </div>
    </main>
  );
}

export default WelcomePage;
