export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
let csrf = '';
export const setCsrf = (t: string) => (csrf = t);

const OFFLINE_DB = 'crazy-gang-offline-v1';
let offlineKey: Promise<CryptoKey> | null = null;
function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Stockage hors connexion indisponible.'));
  });
}
async function getOfflineKey(): Promise<CryptoKey> {
  if (!offlineKey) offlineKey = (async () => {
    const db = await openOfflineDb();
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction('keys', 'readonly');
      const request = tx.objectStore('keys').get('device-key');
      request.onsuccess = () => resolve(request.result as CryptoKey | undefined);
      request.onerror = () => reject(request.error);
    });
    if (existing) { db.close(); return existing; }
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('keys', 'readwrite');
      tx.objectStore('keys').put(key, 'device-key');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return key;
  })();
  return offlineKey;
}
const cacheable = (path: string) => path === '/me' || path === '/bootstrap' || path === '/community' ||
  path === '/notifications' || path === '/me/sessions' || path === '/status' || path.startsWith('/search?') ||
  /^\/rooms\/[0-9a-f-]+\/(?:messages|media)(?:\?.*)?$/i.test(path) ||
  /^\/members\/[0-9a-f-]+\/profile$/i.test(path);
async function cacheOffline(path: string, value: unknown, userId: string) {
  if (!userId || !('indexedDB' in window) || !crypto?.subtle) return;
  try {
    const key = await getOfflineKey(), iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite');
      tx.objectStore('records').put({ key: userId + '|' + path, iv: Array.from(iv), cipher });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch { /* l’expérience en ligne reste prioritaire si le stockage local est indisponible. */ }
}
async function readOffline(path: string): Promise<any | undefined> {
  const userId = safeGet('cg-offline-user');
  if (!userId || !('indexedDB' in window) || !crypto?.subtle) return undefined;
  try {
    const db = await openOfflineDb();
    const record = await new Promise<any>((resolve, reject) => {
      const tx = db.transaction('records', 'readonly');
      const request = tx.objectStore('records').get(userId + '|' + path);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    if (!record) return undefined;
    const key = await getOfflineKey();
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(record.iv) }, key, record.cipher);
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { return undefined; }
}
async function clearOffline(userId: string) {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite');
      const store = tx.objectStore('records');
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const item = cursor.result;
        if (item) {
          if (String(item.key).startsWith(userId + '|')) item.delete();
          item.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch { /* aucune donnée sensible n’est affichée à un autre compte si le cache est inaccessible. */ }
}
export async function api<T = any>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api' + path, {
      method, signal, credentials: 'same-origin',
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' ? { 'x-csrf-token': csrf } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (method === 'GET' && cacheable(path)) {
      const cached = await readOffline(path);
      if (cached !== undefined) {
        if (path === '/me' && cached?.id) {
          const userId = String(cached.id);
          safeSet('cg-offline-user', userId);
          navigator.serviceWorker?.controller?.postMessage({ type: 'offline-user', userId });
          navigator.serviceWorker?.ready.then((registration) => registration.active?.postMessage({ type: 'offline-user', userId })).catch(() => {});
        }
        return cached as T;
      }
    }
    throw error;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    // A sleeping service may answer with 502/503 instead of a rejected network request.
    // Never hide authentication or authorization failures behind a local cached identity.
    if (method === 'GET' && r.status >= 500 && cacheable(path)) {
      const cached = await readOffline(path);
      if (cached !== undefined) return cached as T;
    }
    throw new ApiError(r.status, data.error || 'Erreur réseau');
  }
  if (method === 'GET' && cacheable(path)) {
    const userId = path === '/me' && data?.id ? String(data.id) : safeGet('cg-offline-user');
    if (path === '/me' && data?.id) {
      const previous = safeGet('cg-offline-user');
      const nextUser = String(data.id);
      if (previous && previous !== nextUser) {
        await clearOffline(previous);
        safeSet('cg-queue:' + previous, '');
        navigator.serviceWorker?.controller?.postMessage({ type: 'clear-private-media', userId: previous });
      }
      safeSet('cg-offline-user', nextUser);
      navigator.serviceWorker?.ready.then((registration) => registration.active?.postMessage({ type: 'offline-user', userId: nextUser })).catch(() => {});
    }
    if (userId) void cacheOffline(path, data, userId);
  }
  if (path === '/logout' && method === 'POST') {
    const userId = safeGet('cg-offline-user');
    if (userId) {
      await clearOffline(userId);
      safeSet('cg-queue:' + userId, '');
      navigator.serviceWorker?.controller?.postMessage({ type: 'clear-private-media', userId });
    }
    safeSet('cg-offline-user', '');
  }
  return data as T;
}
export type Uploaded = { id: string; category: string; filename: string; mime: string; size: number };

/** Envoi direct vers le stockage privé, par segments, avec reprise et annulation. */
export async function upload(file: Blob, name: string, opts: { roomId?: string; purpose?: string; voice?: boolean }, onProgress: (p: number) => void, signal?: AbortSignal): Promise<Uploaded> {
  const key = `cg-up:${opts.purpose || 'message'}:${opts.roomId || ''}:${name}:${file.size}`;
  let info: { id: string; partSize: number; parts: number; done?: number[] } | undefined;
  const saved = safeGet(key);
  if (saved) info = await api(`/uploads/${saved}`, 'GET', undefined, signal).then((i) => (i.size === file.size ? i : undefined)).catch(() => undefined);
  if (!info) { info = await api('/uploads', 'POST', { filename: name, size: file.size, ...opts }, signal); safeSet(key, info!.id); }
  const done = new Set(info!.done || []);
  let sent = 0;
  for (let n = 1; n <= info!.parts; n++) {
    const chunk = file.slice((n - 1) * info!.partSize, n * info!.partSize);
    if (!done.has(n)) {
      for (let attempt = 1; ; attempt++) {
        try {
          const { url } = await api(`/uploads/${info!.id}/parts/${n}`, 'POST', {}, signal);
          await put(url, chunk, (loaded) => onProgress((sent + loaded) / file.size), signal);
          break;
        } catch (e) {
          if (signal?.aborted) { await api(`/uploads/${info!.id}`, 'DELETE').catch(() => {}); safeSet(key, ''); throw e; }
          if (attempt >= 3 || (e instanceof ApiError && e.status < 500 && e.status !== 429)) throw e;
          await new Promise((r) => setTimeout(r, attempt * 2000));
        }
      }
    }
    sent += chunk.size; onProgress(sent / file.size);
  }
  try { return await api(`/uploads/${info!.id}/complete`, 'POST', {}, signal); }
  finally { safeSet(key, ''); }
}
function put(url: string, body: Blob, progress: (n: number) => void, signal?: AbortSignal) {
  return new Promise<void>((ok, ko) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.upload.onprogress = (e) => progress(e.loaded);
    x.onload = () => (x.status < 300 ? ok() : ko(new Error('Segment refusé par le stockage')));
    x.onerror = () => ko(new Error('Connexion interrompue pendant l’envoi'));
    x.onabort = () => ko(new Error('Envoi annulé'));
    signal?.addEventListener('abort', () => x.abort(), { once: true });
    x.send(body);
  });
}
export const safeGet = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
export const safeSet = (k: string, v: string) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* stockage indisponible */ } };

export async function readOfflineQueue<T>(userId: string): Promise<T[]> {
  if (safeGet('cg-offline-user') !== userId) return [];
  const value = await readOffline('/offline-queue');
  if (Array.isArray(value)) return value as T[];
  // Migration unique de l’ancienne file locale non chiffrée, sans perdre les messages en attente.
  const legacyKey = `cg-queue:${userId}`;
  try {
    const legacy = JSON.parse(safeGet(legacyKey) || '[]');
    if (Array.isArray(legacy) && legacy.length) {
      await writeOfflineQueue(userId, legacy as T[]);
      safeSet(legacyKey, '');
      return legacy as T[];
    }
  } catch { safeSet(legacyKey, ''); }
  return [];
}
export async function writeOfflineQueue<T>(userId: string, value: T[]): Promise<void> {
  if (safeGet('cg-offline-user') !== userId) return;
  await cacheOffline('/offline-queue', value, userId);
}
