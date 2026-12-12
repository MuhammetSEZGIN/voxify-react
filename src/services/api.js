import axios from "axios";
import { clearAuthSession, getAuthSessionVersion, persistSet } from "../utils/authSession";

const API_URL = import.meta.env.VITE_BASE_URL || "http://localhost:5000";
const REVOKED_SESSION_MESSAGE = "Session is no longer valid. Please sign in again.";

const api = axios.create({
  baseURL: API_URL,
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

    console.log(`[API REQUEST] ${config.method?.toUpperCase()} ${config.baseURL}${config.url}`);

    const token = config.skipAuth ? null : localStorage.getItem("token");
    if (token) {
      config.headers["Authorization"] = `Bearer ${token}`;
      config.authSessionVersion = version;
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Eşzamanlı 401'lerde tek bir refresh isteği paylaşılır.
let pendingRefresh;

async function refreshAccessToken(version) {
  const refreshToken = localStorage.getItem("refreshToken");
  if (!refreshToken) {
    throw new Error("Refresh token yok");
  }

  const rawUser = localStorage.getItem("user");
  let userId = "";
  try {
    userId = rawUser ? JSON.parse(rawUser)?.id ?? "" : "";
  } catch {
    userId = "";
  }

  // Interceptor döngüsüne girmemek için ayrı, temiz bir axios örneği kullanılır.
  const response = await axios.post(`${API_URL}/identity/refresh-token`, {
    userId,
    refreshToken,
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

  const tokenWrite = persistSet("token", newToken, version);
  const refreshTokenWrite = newRefreshToken && persistSet("refreshToken", newRefreshToken, version);
  await Promise.all([tokenWrite, refreshTokenWrite]);
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config, response } = error;
    const version = config?.authSessionVersion;

    if (response?.status !== 401 || version !== getAuthSessionVersion()) throw error;

    if (response.data?.message === REVOKED_SESSION_MESSAGE) {
      await clearAuthSession(version);
      throw error;
    }

    if (config._retry || config.skipAuthRefresh) throw error;
    config._retry = true;

    try {
      const currentToken = localStorage.getItem("token");
      if (config.headers["Authorization"] === `Bearer ${currentToken}`) {
        if (pendingRefresh?.version !== version) {
          const promise = refreshAccessToken(version).finally(() => {
            if (pendingRefresh?.promise === promise) pendingRefresh = undefined;
          });
          pendingRefresh = { version, promise };
        }
        await pendingRefresh.promise;
      }
    } catch (refreshError) {
      console.error("Token yenileme başarısız:", refreshError);
      if (refreshError.response?.status !== 503) await clearAuthSession(version);
      throw error;
    }

    if (version !== getAuthSessionVersion()) throw error;
    return api(config);
  }
);

export default api;
