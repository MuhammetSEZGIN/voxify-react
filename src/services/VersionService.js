const DEFAULT_UPDATE_HOST = 'https://app.voxify.com.tr';

/**
 * VersionService
 * VersionControlService üzerinden son sürüm bilgilerini çeker.
 */
export const VersionService = {
  /**
   * Sunucudaki en güncel yayın bilgisini getirir.
   * @param {string} target - Platform hedefi (varsayılan: 'windows-x86_64')
   * @returns {Promise<{ version: string, notes: string, pub_date: string, url?: string } | null>}
   */
  async getLatestRelease(target = 'windows-x86_64') {
    try {
      const baseUrl = (import.meta.env.VITE_BASE_URL && !import.meta.env.VITE_BASE_URL.includes('localhost'))
        ? import.meta.env.VITE_BASE_URL
        : DEFAULT_UPDATE_HOST;

      const response = await fetch(`${baseUrl}/update/${target}/0.0.0`, {
        headers: {
          'Accept': 'application/json',
        },
      });

      if (!response.ok) {
        if (response.status === 204) {
          return null;
        }
        throw new Error(`Sürüm servisi yanıtı: ${response.status}`);
      }

      const data = await response.json();
      const artifactUrl = data.platforms?.[target]?.url || data.url || null;

      return {
        version: data.version,
        notes: data.notes || '',
        pubDate: data.pub_date,
        url: artifactUrl,
      };
    } catch (err) {
      console.warn('[VersionService] Son sürüm bilgisi alınamadı:', err);
      return null;
    }
  },
};
