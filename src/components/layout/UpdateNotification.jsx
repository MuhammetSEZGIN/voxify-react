import React from 'react';
import UpdateLogo from './UpdateLogo';
import '../../styles/update-notification.css';

function UpdateNotification({ updateInfo, status, progress, errorMsg, onInstall, onDismiss }) {
  if (!updateInfo) return null;

  const isDownloading = status === 'downloading';
  const isError = status === 'error';

  return (
    <div className="update-notification" data-updating={isDownloading}>
      <div className="update-notification__icon">
        <UpdateLogo active={isDownloading} progress={progress} />
      </div>
      <div className="update-notification__content">
        <div className="update-notification__title">
          Voxify {updateInfo.version}{!isDownloading && ' mevcut'}
        </div>
        {!isDownloading && updateInfo.body && (
          <div className="update-notification__notes">{updateInfo.body}</div>
        )}
        {isDownloading && progress !== null && (
          <div className="update-notification__progress-bar" role="progressbar" aria-label="Voxify güncellemesi" aria-valuenow={progress}>
            <div
              className="update-notification__progress-fill"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
        {isError && errorMsg && (
          <div className="update-notification__error">{errorMsg}</div>
        )}
      </div>
      <div className="update-notification__actions">
        {!isDownloading && (
          <>
            <button
              className="update-notification__btn update-notification__btn--primary"
              onClick={onInstall}
            >
              {isError ? 'Tekrar Dene' : 'Güncelle'}
            </button>
            <button
              className="update-notification__btn update-notification__btn--ghost"
              onClick={onDismiss}
            >
              Daha sonra
            </button>
          </>
        )}
        {isDownloading && (
          <span className="update-notification__downloading" role="status">
            {progress === 100 ? 'Kurulum hazırlanıyor…' : 'İndiriliyor…'}
            {progress !== null && progress < 100 && <span aria-hidden="true"> %{progress}</span>}
          </span>
        )}
      </div>
    </div>
  );
}

export default UpdateNotification;
