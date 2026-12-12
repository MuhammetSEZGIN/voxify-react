import { useState } from 'react';
import UpdateLogo from '../components/layout/UpdateLogo';
import '../styles/welcome.css';

const baseUrl = (import.meta.env.VITE_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '');
const downloadUrl = import.meta.env.VITE_VERSION_LINK?.trim();
const target = 'windows-x86_64';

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

function WelcomePage() {
  const [version, setVersion] = useState(null);
  const [status, setStatus] = useState('idle');
  const [hovered, setHovered] = useState(false);
  const checking = status === 'checking';
  const active = checking || hovered;
  // The updater feed can point to a signed ZIP. Use the manual installer route for browsers.
  const installer = version ? `${baseUrl}/download/${target}/${version}` : downloadUrl;

  async function checkVersion() {
    setStatus('checking');
    try {
      const response = await fetch(`${baseUrl}/update/${target}/0.0.0`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok || response.status === 204) throw new Error('Release unavailable');
      const data = await response.json();
      if (typeof data?.version !== 'string' || !/^\d+(?:\.\d+){1,3}$/.test(data.version)) {
        throw new Error('Invalid release version');
      }
      setVersion(data.version);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }

  return (
    <main className="welcome-page" data-active={active}>
      <div className="welcome-page__card">
        <div className="welcome-page__hero">
          <div className="welcome-page__visual" aria-hidden="true">
            <Waveform />
            <div
              className="welcome-page__logo-wrapper"
              onPointerEnter={() => setHovered(true)}
              onPointerLeave={() => setHovered(false)}
            >
              <UpdateLogo active={active} />
            </div>
            <Waveform />
          </div>
          <h1 className="welcome-page__title">Voxify</h1>
          <p className="welcome-page__hint">Sohbete katılmak için bir klan seç.</p>
        </div>

        <div className="welcome-page__download-card">
          <div className="welcome-page__version-row">
            <span className="welcome-page__version-badge" role="status" data-current={status === 'ready'}>
              <span className="welcome-page__version-dot" />
              {version ? `Windows v${version}` : 'Windows'}
            </span>
            <button
              type="button"
              className="welcome-page__check-btn"
              onClick={checkVersion}
              disabled={checking}
            >
              <span aria-hidden="true" className={`material-symbols-outlined welcome-page__check-icon ${checking ? 'welcome-page__check-icon--spin' : ''}`}>
                sync
              </span>
              {checking ? 'Kontrol ediliyor…' : 'Sürümü Kontrol Et'}
            </button>
          </div>
          {status === 'error' && (
            <div role="alert" className="welcome-page__status-alert">
              Sürüm bilgisi alınamadı. Tekrar dene.
            </div>
          )}
          {installer && (
            <a
              id="download-btn"
              className="welcome-page__download-btn"
              href={installer}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="material-symbols-outlined" aria-hidden="true">download</span>
              Voxify’ı indir
            </a>
          )}
        </div>
      </div>
    </main>
  );
}

export default WelcomePage;
