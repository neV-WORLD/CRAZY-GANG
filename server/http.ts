export class HttpError extends Error {
  constructor(public statusCode: number, message: string, public retryAfter?: number) { super(message); }
}
export const fail = (code: number, message: string, retryAfter?: number): never => { throw new HttpError(code, message, retryAfter); };

/** Limiteur à fenêtre glissante en mémoire (une seule instance sur le plan gratuit). */
export function limiter() {
  const hits = new Map<string, number[]>();
  return (key: string, max: number, windowMs: number) => {
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => t > now - windowMs);
    if (list.length >= max) {
      const wait = Math.ceil((list[0] + windowMs - now) / 1000);
      fail(429, `Trop de requêtes : réessaie dans ${wait} s. Rien n'a été perdu.`, wait);
    }
    list.push(now); hits.set(key, list);
    if (hits.size > 5000) for (const [k, v] of hits) if (v[v.length - 1] < now - 3_600_000) hits.delete(k);
  };
}
