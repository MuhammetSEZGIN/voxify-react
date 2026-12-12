import { LazyStore } from "@tauri-apps/plugin-store";

const authStore = new LazyStore("auth.json", { autoSave: true });
const sessionEvents = new EventTarget();
const sessionKeys = ["token", "refreshToken", "user"];

let sessionVersion = 0;
let storeWrites = Promise.resolve();
let pendingClear;

function isTauriRuntime() {
  return Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__);
}

function writeAuthStore(write) {
  if (!isTauriRuntime()) return Promise.resolve();

  // An earlier token write must finish before the desktop session is cleared.
  storeWrites = storeWrites.then(write).catch((error) => {
    console.error("[Auth] Tauri oturum deposu güncellenemedi:", error);
  });
  return storeWrites;
}

export function getAuthSessionVersion() {
  return sessionVersion;
}

export function onAuthSessionCleared(listener) {
  sessionEvents.addEventListener("cleared", listener);
  return () => sessionEvents.removeEventListener("cleared", listener);
}

export async function persistGet(key) {
  const localValue = localStorage.getItem(key);
  if (localValue !== null || !isTauriRuntime()) return localValue;

  try {
    await storeWrites;
    return (await authStore.get(key)) ?? null;
  } catch (error) {
    console.error("[Auth] Tauri oturum deposu okunamadı:", error);
    return null;
  }
}

export function persistSet(key, value, version = sessionVersion) {
  if (version !== sessionVersion) return Promise.resolve();

  localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
  return writeAuthStore(() => authStore.set(key, value));
}

export function clearAuthSession(version = sessionVersion, { passwordChanged = false } = {}) {
  if (version !== sessionVersion) {
    if (pendingClear?.version !== version) return Promise.resolve();
    pendingClear.passwordChanged ||= passwordChanged;
    return pendingClear.promise;
  }

  sessionVersion += 1;
  sessionKeys.forEach((key) => localStorage.removeItem(key));
  const clearing = { version, passwordChanged };
  clearing.promise = writeAuthStore(async () => {
    await authStore.clear();
    await authStore.save();
  }).then(() => {
    sessionEvents.dispatchEvent(new CustomEvent("cleared", { detail: { passwordChanged: clearing.passwordChanged } }));
  });
  pendingClear = clearing;
  return clearing.promise;
}
