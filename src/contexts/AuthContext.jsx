import React, { createContext, useMemo, useState, useEffect, useCallback } from "react";
import AuthService from "../services/AuthService";
import UserService from "../services/UserService";
import {
  clearAuthSession,
  getAuthSessionVersion,
  onAuthSessionCleared,
  persistGet,
  persistSet,
} from "../utils/authSession";

const AuthContext = createContext(null);

function decodeJwt(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + (4 - (base64.length % 4)) % 4, "=");
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function mapClaimsToUser(decoded) {
  if (!decoded) return null;

  const claimMap = {
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name': 'userName',
    'unique_name': 'userName',
    'name': 'userName',
    'preferred_username': 'userName',
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': 'id',
    'nameid': 'id',
    'sub': 'id',
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': 'email',
    'email': 'email',
    'http://schemas.microsoft.com/ws/2008/06/identity/claims/role': 'role',
    'role': 'role',
    'picture': 'avatarUrl',
    'IsEmailConfirmed': 'emailConfirmed',
  };

  const user = {};
  for (const [key, value] of Object.entries(decoded)) {
    const mapped = claimMap[key];
    if (mapped) user[mapped] = value;
    else user[key] = value;
  }

  if (!user.userName) user.userName = user.email || user.id || 'User';
  if (typeof user.emailConfirmed === 'string') {
    user.emailConfirmed = user.emailConfirmed.toLowerCase() === 'true';
  }
  return user;
}

// JWT yalnızca oturum kimliği için yeterlidir; avatar, biyografi ve değişmiş
// e-posta gibi güncel profil alanlarının tek kaynağı `/identity/user/me`'dir.
// İstek geçici olarak başarısız olursa oturum açmayı engellemeden claim verisine
// geri düşeriz.
async function hydrateUserProfile(baseUser) {
  try {
    const profile = await UserService.getMe();
    return { ...baseUser, ...profile };
  } catch (error) {
    console.warn('[Auth] Profil başlangıçta eşitlenemedi:', error.message);
    return baseUser;
  }
}

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [passwordChanged, setPasswordChanged] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const version = getAuthSessionVersion();
    const isCurrent = () => !cancelled && version === getAuthSessionVersion();
    const unsubscribe = onAuthSessionCleared(({ detail }) => {
      setToken(null);
      setUser(null);
      setLoading(false);
      setPasswordChanged(detail.passwordChanged);
    });

    const initAuth = async () => {
      try {
        const storedToken = await persistGet("token");
        if (!storedToken || !isCurrent()) return;
        const storedRefreshToken = await persistGet("refreshToken");
        const rawUser = await persistGet("user");
        if (!isCurrent()) return;
        const storedUser = typeof rawUser === "string"
          ? (() => { try { return JSON.parse(rawUser); } catch { return null; } })()
          : rawUser;

        // Restore credentials when the desktop store survived an update.
        if (!localStorage.getItem("token")) {
          localStorage.setItem("token", storedToken);
          if (storedRefreshToken) localStorage.setItem("refreshToken", storedRefreshToken);
          if (storedUser) localStorage.setItem("user", JSON.stringify(storedUser));
        }

        const decoded = decodeJwt(storedToken);
        const now = Math.floor(Date.now() / 1000);
        let nextUser = storedUser ?? mapClaimsToUser(decoded?.user ?? decoded);

        if (decoded?.exp && decoded.exp <= now) {
          if (!storedRefreshToken) {
            await clearAuthSession(version);
            return;
          }
          const userId = storedUser?.id || decoded?.sub || decoded?.nameid || '';
          const data = await AuthService.refreshToken(userId, storedRefreshToken);
          if (!isCurrent()) return;

          const refreshedToken = data.accessToken || data.token;
          nextUser = mapClaimsToUser(decodeJwt(refreshedToken));
          if (!nextUser) throw new Error("Token refresh failed");
          if (storedUser?.id) nextUser.id = storedUser.id;
          if (storedUser?.sessionId) nextUser.sessionId = storedUser.sessionId;
          await persistSet("token", refreshedToken, version);
          if (data.refreshToken) await persistSet("refreshToken", data.refreshToken, version);
        }

        if (!isCurrent()) return;
        const hydratedUser = await hydrateUserProfile(nextUser);
        if (!isCurrent()) return;
        setToken(localStorage.getItem("token"));
        setUser(hydratedUser);
        if (hydratedUser) await persistSet("user", hydratedUser, version);
      } catch (error) {
        if (isCurrent()) {
          console.error("[Auth] Oturum geri yüklenemedi:", error);
          await clearAuthSession(version);
        }
      } finally {
        if (isCurrent()) setLoading(false);
      }
    };

    initAuth();
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const login = useCallback(async (userName, password) => {
    const version = getAuthSessionVersion();
    try {
      const userData = { userName, password, deviceInfo: navigator.userAgent };
      const data = await AuthService.login(userData);
      const tkn = data.accessToken || data.token;
      const rtkn = data.refreshToken;

      if (!tkn || !decodeJwt(tkn)) {
        throw new Error('Giriş yanıtında geçerli bir erişim tokenı bulunamadı.');
      }

      await persistSet("token", tkn, version);
      if (rtkn) await persistSet("refreshToken", rtkn, version);

      const decoded = decodeJwt(tkn);
      let nextUser = data.user ? mapClaimsToUser(data.user) : mapClaimsToUser(decoded);
      if (nextUser && data.userID) nextUser.id = data.userID;
      if (nextUser && data.sessionId) nextUser.sessionId = data.sessionId;
      nextUser = await hydrateUserProfile(nextUser);
      if (version !== getAuthSessionVersion()) throw new Error("Oturum kapatıldı. Tekrar giriş yapın.");
      setUser(nextUser);
      setToken(localStorage.getItem("token"));
      setPasswordChanged(false);
      if (nextUser) await persistSet("user", nextUser, version);
    } catch (error) {
      console.error("Login error", error);
      throw error;
    }
  }, []);

  const register = useCallback(async (userData) => {
    const version = getAuthSessionVersion();
    try {
      const data = await AuthService.register(userData);
      const tkn = data.accessToken || data.token;
      const rtkn = data.refreshToken;

      if (tkn) await persistSet("token", tkn, version);
      if (rtkn) await persistSet("refreshToken", rtkn, version);

      const decoded = decodeJwt(tkn);
      const rawUser = data.user ?? decoded?.user ?? decoded;
      const nextUser = await hydrateUserProfile(mapClaimsToUser(rawUser));
      if (version !== getAuthSessionVersion()) throw new Error("Oturum kapatıldı. Tekrar giriş yapın.");
      setUser(nextUser);
      setToken(tkn ? localStorage.getItem("token") : null);
      setPasswordChanged(false);
      if (nextUser) await persistSet("user", nextUser, version);
    } catch (error) {
      console.error("Registration error", error);
      throw error;
    }
  }, []);

  // Profil güncellemesi gibi backend'den dönen kısmi verilerle in-memory user'ı yeniler.
  const updateUser = useCallback(async (updates) => {
    const version = getAuthSessionVersion();
    setUser((prev) => {
      if (!prev || version !== getAuthSessionVersion()) return prev;
      const next = { ...prev, ...updates };
      persistSet("user", next, version);
      return next;
    });
  }, []);

  const logout = useCallback(async () => {
    const version = getAuthSessionVersion();
    try {
      if (user?.sessionId) await AuthService.logoutSession(user.sessionId);
    } catch (error) {
      console.error("Logout session error", error);
    }
    await clearAuthSession(version);
  }, [user?.sessionId]);

  const value = useMemo(
    () => ({ user, token, isAuthenticated: !!token, loading, login, register, logout, updateUser, passwordChanged }),
    [user, token, loading, login, register, logout, updateUser, passwordChanged]
  );

  return <AuthContext.Provider value={value}>{!loading && children}</AuthContext.Provider>;
}

export { AuthProvider, AuthContext };
