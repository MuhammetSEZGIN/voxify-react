import axios from "axios";
import {
  clearAuthSession,
  getAuthItem,
  getAuthSessionVersion,
  onAuthSessionCleared,
  setAuthItem,
} from "../utils/authStorage";

const API_URL = import.meta.env.VITE_BASE_URL || "http://localhost:5000";
const API_TIMEOUT_MS = 15000;

const api = axios.create({
  baseURL: API_URL,
  timeout: API_TIMEOUT_MS,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use(
  (config) => {
    const version = getAuthSessionVersion();
    if (config.authSessionVersion !== undefined && config.authSessionVersion !== version) {
      throw new axios.CanceledError("Oturum değişti");
    }
    const token = config.skipAuth ? null : getAuthItem("token");
    if (token) {
      config.authSessionVersion = version;
      config.headers["Authorization"] = `Bearer ${token}`;
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Eşzamanlı 401'lerde tek bir refresh isteği paylaşılır.
let refreshPromise = null;
onAuthSessionCleared(() => {
  refreshPromise = null;
});

async function refreshAccessToken(version) {
  const refreshToken = getAuthItem("refreshToken");
  if (!refreshToken) {
    throw new Error("Refresh token yok");
  }

  const rawUser = getAuthItem("user");
  const userId = (() => {
    try {
      return rawUser ? JSON.parse(rawUser)?.id ?? "" : "";
    } catch {
      return "";
    }
  })();

  // Interceptor döngüsüne girmemek için ayrı, temiz bir axios örneği kullanılır.
  const response = await axios.post(`${API_URL}/identity/refresh-token`, {
    userId,
    refreshToken,
  }, {
    timeout: API_TIMEOUT_MS,
  });

  const result = response.data;
  if (!result?.isSuccessfull) {
    throw new Error(result?.message || "Token refresh failed");
  }

  const data = result.data ?? result;
  const newToken = data.accessToken || data.token;
  const newRefreshToken = data.refreshToken;
  if (!newToken) {
    throw new Error("Refresh yanıtında token yok");
  }

  if (version !== getAuthSessionVersion()) throw new axios.CanceledError("Oturum değişti");
  setAuthItem("token", newToken);
  if (newRefreshToken) setAuthItem("refreshToken", newRefreshToken);

  return newToken;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config, response } = error;
    const version = config?.authSessionVersion;
    if (response?.status !== 401 || version !== getAuthSessionVersion()) throw error;

    if (response.data?.message === "Session is no longer valid. Please sign in again." ||
        config.url?.includes("/identity/refresh-token")) {
      clearAuthSession(version);
      throw error;
    }

    if (config._retry || config.skipAuthRefresh) throw error;
    config._retry = true;

    try {
      if (!refreshPromise) {
        refreshPromise = refreshAccessToken(version).finally(() => {
          if (version === getAuthSessionVersion()) refreshPromise = null;
        });
      }
      await refreshPromise;
      return api(config);
    } catch (refreshError) {
      if (refreshError.response?.status !== 503) clearAuthSession(version);
      throw error;
    }
  }
);

export default api;
