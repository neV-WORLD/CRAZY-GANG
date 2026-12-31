export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
let csrf = '';
export const setCsrf = (t: string) => (csrf = t);

export async function api<T = any>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch('/api' + path, {
    method, signal, credentials: 'same-origin',
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' ? { 'x-csrf-token': csrf } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data.error || 'Erreur réseau');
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
