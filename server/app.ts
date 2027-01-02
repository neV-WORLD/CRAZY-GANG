import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import fstatic from '@fastify/static';
import websocket from '@fastify/websocket';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z, ZodError } from 'zod';
import type pg from 'pg';
import type { Config } from './config.js';
import { createStorage } from './storage.js';
import { HttpError, fail, limiter } from './http.js';
import { cookieName, loadSession, type Me } from './auth.js';
import { createHub } from './hub.js';
import { authRoutes } from './routes/auth.js';
import { chatRoutes } from './routes/chat.js';
import { socialRoutes } from './routes/social.js';
import { callRoutes } from './routes/calls.js';
import { markDelivered } from './notify.js';
import { mediaRoutes } from './routes/media.js';
import { adminRoutes } from './routes/admin.js';
import { communityRoutes } from './routes/community.js';
import { settings } from './settings.js';

export type Ctx = ReturnType<typeof createContext>;
function createContext(db: pg.Pool, config: Config) {
  const storage = config.objectStorage ? createStorage(config.objectStorage) : null;
  const limit = limiter();
  const hub = createHub(db, config);
  const auth = async (req: FastifyRequest, reply: FastifyReply): Promise<Me> => {
    const me = await loadSession(db, req.cookies[cookieName(config.prod)], config.prod, reply);
    if (!me) return fail(401, 'Connexion requise');
    if (req.method !== 'GET' && req.headers['x-csrf-token'] !== me.csrf) fail(403, 'Jeton CSRF invalide : recharge la page.');
    limit(`api:${me.id}`, 600, 60_000);
    return me;
  };
  const audit = (actor: string, action: string, target = '', details: object = {}) =>
    db.query('INSERT INTO admin_audit_logs(actor_id,action,target,details) VALUES($1,$2,$3,$4)', [actor, action, target, details]);
  return { db, config, storage, limit, hub, auth, audit, settings: settings(db, config) };
}
export const parse = <T extends z.ZodType>(s: T, v: unknown): z.infer<T> => s.parse(v ?? {});
export const uuid = z.string().uuid();

export async function buildApp(db: pg.Pool, config: Config) {
  const app = Fastify({
    // En production derrière le proxy Render : on fait confiance au seul dernier relais.
    trustProxy: config.prod ? (_addr: string, hop: number) => hop < 1 : false,
    bodyLimit: 64 * 1024,
    logger: process.env.LOG === 'off' ? false : {
      level: 'info',
      // Ni corps, ni cookies, ni paramètres d'URL dans les journaux.
      serializers: { req: (r) => ({ method: r.method, url: r.url.split('?')[0] }) },
    },
  });
  const ctx = createContext(db, config);
  if (ctx.storage && config.prod && config.appOrigin) {
    try {
      await ctx.storage.configureCors(config.appOrigin);
      app.log.info('CORS du stockage configuré pour l’origine de CRAZY GANG.');
    } catch (err) {
      const e = err as { name?: string; code?: string; Code?: string };
      app.log.error(
        { errorName: e?.name, errorCode: e?.Code || e?.code },
        'Impossible de configurer automatiquement le CORS du stockage ; la messagerie reste disponible.',
      );
    }
  }
  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: 4 * 1024 } });

  const r2 = ctx.storage?.origin || '';
  app.addHook('onRequest', async (req, reply) => {
    reply.headers({
      'content-security-policy': `default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: ${r2}; media-src 'self' blob: ${r2}; connect-src 'self' ${r2} https://cdn.jsdelivr.net https://*.livekit.cloud wss://*.livekit.cloud; worker-src 'self'; manifest-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
      'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
      'permissions-policy': 'camera=(self), geolocation=(), microphone=(self)',
      'cross-origin-opener-policy': 'same-origin',
      ...(config.prod ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' } : {}),
    });
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      const expected = config.appOrigin || `${req.protocol}://${req.headers.host}`;
      if (origin && origin !== expected) fail(403, 'Origine refusée');
    }
  });
  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) {
      if (err.retryAfter) reply.header('retry-after', err.retryAfter);
      return reply.code(err.statusCode).send({ error: err.message, retryAfter: err.retryAfter });
    }
    if (err instanceof ZodError) return reply.code(400).send({ error: 'Données invalides : ' + err.issues.map((i) => i.path.join('.') || i.message).join(', ') });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: 'Requête refusée' });
    req.log.error({ err: { message: err.message, code: err.code } }, 'erreur');
    ctx.hub.noteError(`${req.method} ${req.url.split('?')[0]} : ${err.code || err.name}`);
    return reply.code(500).send({ error: 'Erreur du serveur. Réessaie.' });
  });

  app.get('/healthz', async (_req, reply) => {
    try { await db.query('SELECT 1'); return { ok: true }; }
    catch { return reply.code(503).send({ ok: false }); }
  });
  authRoutes(app, ctx);
  chatRoutes(app, ctx);
  callRoutes(app, ctx);
  socialRoutes(app, ctx);
  ctx.hub.hooks.delivered = (userId, roomId) => markDelivered(db, ctx.hub, userId, roomId);
  mediaRoutes(app, ctx);
  adminRoutes(app, ctx);
  communityRoutes(app, ctx);
  app.get('/ws', { websocket: true }, (socket, req) => ctx.hub.connect(socket as any, req));

  const here = path.dirname(fileURLToPath(import.meta.url));
  const dist = [path.join(here, '../dist/web'), path.join(here, '../web')].find((d) => existsSync(path.join(d, 'index.html')));
  if (dist) await app.register(fstatic, { root: dist });
  app.setNotFoundHandler((req, reply) => {
    if (dist && req.method === 'GET' && !req.url.startsWith('/api') && !/\.\w+$/.test(req.url.split('?')[0])) return reply.sendFile('index.html');
    return reply.code(404).send({ error: 'Introuvable' });
  });

  const sweeper = setInterval(() => ctx.hub.sweep().catch(() => {}), 30_000);
  sweeper.unref();
  app.addHook('onClose', async () => { clearInterval(sweeper); ctx.hub.close(); });
  return app;
}
