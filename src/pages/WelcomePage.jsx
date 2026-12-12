import React, { useState, useContext, useEffect, useCallback } from 'react';
import '../styles/welcome.css';
import { UpdaterContext } from '../hooks/useUpdater';
import { isTauriRuntime } from '../hooks/useWindowControls';
import { VersionService } from '../services/VersionService';
import packageJson from '../../package.json';
import UpdateLogo from '../components/layout/UpdateLogo';

const DOWNLOAD_URL = import.meta.env.VITE_VERSION_LINK;

const waveformHeights = [
  25, 39, 66, 48, 24, 34, 80, 100, 60, 45, 68, 37, 21, 15, 33, 52,
  40, 28, 60, 82, 54, 28, 38, 19, 13, 31, 46, 25, 17, 10, 18, 9,
];

function Waveform() {
  return (
    <div className="welcome-page__waveform">
      {waveformHeights.map((height, index) => (
        <span key={index} style={{ height: `${height}%`, '--bar': index }} />
      ))}
    </div>
  );
}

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
  const { updateInfo, status, errorMsg, checkForUpdate, installUpdate } = useContext(UpdaterContext);
  const checking = status === 'checking';

  return (
    <div className="welcome-page__download-card">
      <div className="welcome-page__version-row">
        <span className="welcome-page__version-badge" role="status" data-current={status === 'current'}>
          <span className="welcome-page__version-dot" />
          v{packageJson.version}{status === 'current' && ' · Güncel'}
        </span>
        <button
          type="button"
          className="welcome-page__check-btn"
          onClick={() => checkForUpdate()}
          disabled={checking}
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
          title="Güncelle ve yeniden başlat"
        >
          <span aria-hidden="true" className="material-symbols-outlined">system_update</span>
          Güncelle · v{updateInfo.version}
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
  const { status, progress, updateInfo } = useContext(UpdaterContext);
  const updating = status === 'downloading';
  const active = updating || status === 'checking';

  return (
    <main className="welcome-page" data-active={active} data-updating={updating}>
      <div className="welcome-page__card">
        <div className="welcome-page__hero">
          <div className="welcome-page__visual" aria-hidden="true">
            <Waveform />
            <div className="welcome-page__logo-wrapper">
              <UpdateLogo active={active} progress={updating ? progress : null} />
              {updating && progress !== null && (
                <span className="welcome-page__percent">%{progress}</span>
              )}
            </div>
            <Waveform />
          </div>
          <h1 className="welcome-page__title">Voxify</h1>
          {updating ? (
            <p
              className="welcome-page__hint"
              role="progressbar"
              aria-label="Voxify güncellemesi"
              aria-valuenow={progress ?? undefined}
            >
              v{updateInfo.version} {progress === 100 ? 'kuruluma hazırlanıyor…' : 'indiriliyor…'}
            </p>
          ) : (
            <p className="welcome-page__hint">Sohbete katılmak için bir klan seç.</p>
          )}
        </div>

        {!updating && (isTauriRuntime() ? <DesktopUpdateCard /> : <BrowserDownloadCard />)}
      </div>
    </main>
  );
}

export default WelcomePage;
