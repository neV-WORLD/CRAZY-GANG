import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Ctx, parse, uuid } from '../app.js';
import { cookieName, hashSecret, nickKey, sha, startSession, verifySecret } from '../auth.js';
import { tx } from '../db.js';
import { fail } from '../http.js';

export const nickname = z.string().transform((value) => value.normalize('NFC').trim())
  .refine((value) => { const n = Array.from(value).length; return n >= 2 && n <= 24; }, 'Le surnom doit compter de 2 à 24 caractères.')
  .refine((value) => !/[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u.test(value), 'Les caractères de contrôle ne sont pas autorisés.')
  .refine((value) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(value), 'Le surnom doit contenir des caractères visibles.');
export const secret = z.string().min(8, 'secret : 8 caractères minimum').max(128);
const dummy = hashSecret('leurre-anti-enumeration');
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

export function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, config, limit, hub } = ctx;

  app.get('/api/status', async () => ({
    needsOwner: !(await db.query(`SELECT 1 FROM group_memberships WHERE role='owner'`)).rowCount,
    groupName: (await ctx.settings.get()).groupName,
  }));

  app.post('/api/setup', async (req, reply) => {
    limit(`setup:${req.ip}`, 5, 600_000);
    const b = parse(z.object({ token: z.string(), nickname, secret }), req.body);
    if (config.setupToken.length < 16 || !same(b.token, config.setupToken)) fail(403, 'Code de création du propriétaire invalide.');
    const h = await hashSecret(b.secret);
    const id = await tx(db, async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(727002)');
      if ((await c.query(`SELECT 1 FROM group_memberships WHERE role='owner'`)).rowCount) fail(409, 'Le propriétaire existe déjà.');
      const u = await c.query('INSERT INTO users(nickname,nickname_key,secret_hash) VALUES($1,$2,$3) RETURNING id', [b.nickname, nickKey(b.nickname), h]);
      await c.query(`INSERT INTO group_memberships(user_id,role) VALUES($1,'owner')`, [u.rows[0].id]);
      return u.rows[0].id as string;
    });
    await startSession(db, req, reply, id, config.prod);
    return { ok: true };
  });

  const findInvite = async (t: string) => {
    const { rows } = await db.query(
      `SELECT i.id, i.target_user_id, i.target_nickname_key, coalesce(u.nickname,i.target_nickname,i.label) AS nickname FROM invitations i LEFT JOIN users u ON u.id=i.target_user_id
        WHERE i.token_hash=$1 AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now()`, [sha(t)]);
    if (!rows[0]) fail(404, 'Invitation invalide, expirée ou déjà utilisée.');
    return rows[0];
  };
  app.post('/api/invite/check', async (req) => {
    limit(`inv:${req.ip}`, 20, 600_000);
    const b = parse(z.object({ token: z.string().max(100) }), req.body);
    const i = await findInvite(b.token);
    return { reset: !!i.target_user_id, nickname: i.nickname };
  });

  app.post('/api/invite/accept', async (req, reply) => {
    limit(`inv:${req.ip}`, 20, 600_000);
    const b = parse(z.object({ token: z.string().max(100), nickname: nickname.optional(), secret }), req.body);
    await findInvite(b.token);
    const h = await hashSecret(b.secret);
    const userId = await tx(db, async (c) => {
      const i = (await c.query(
        `UPDATE invitations SET used_at=now()
          WHERE token_hash=$1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>now()
            AND (target_nickname_key IS NULL OR target_nickname_key=$2)
          RETURNING id,target_user_id,target_nickname_key`,
        [sha(b.token), b.nickname ? nickKey(b.nickname) : null])).rows[0];
      if (!i) fail(404, 'Invitation invalide, expirée ou déjà utilisée.');
      let id: string = i.target_user_id;
      if (id) {
        await c.query('UPDATE users SET secret_hash=$1, failed_logins=0, locked_until=NULL WHERE id=$2', [h, id]);
        await c.query('DELETE FROM sessions WHERE user_id=$1', [id]);
      } else {
        if (!b.nickname) fail(400, 'Choisis un surnom.');
        const u = await c.query('INSERT INTO users(nickname,nickname_key,secret_hash) VALUES($1,$2,$3) ON CONFLICT(nickname_key) DO NOTHING RETURNING id',
          [b.nickname, nickKey(b.nickname!), h]);
        if (!u.rowCount) fail(409, 'Ce surnom est déjà pris.');
        id = u.rows[0].id;
        await c.query('INSERT INTO group_memberships(user_id) VALUES($1)', [id]);
      }
      await c.query('UPDATE invitations SET used_by=$1 WHERE id=$2', [id, i.id]);
      return id;
    });
    hub.dropUser(userId);
    hub.broadcast('room.updated', {});
    const active = await db.query(`SELECT 1 FROM group_memberships WHERE user_id=$1 AND status='active'`, [userId]);
    if (active.rowCount) await startSession(db, req, reply, userId, config.prod);
    return { ok: true };
  });

  app.post('/api/login', async (req, reply) => {
    limit(`login:${req.ip}`, 20, 600_000);
    const b = parse(z.object({ nickname: z.string().max(50), secret: z.string().max(128) }), req.body);
    const { rows } = await db.query(
      `SELECT u.id,u.secret_hash,u.failed_logins,u.locked_until,m.status FROM users u JOIN group_memberships m ON m.user_id=u.id WHERE u.nickname_key=$1`,
      [nickKey(b.nickname.trim())]);
    const u = rows[0];
    if (u?.locked_until && u.locked_until > new Date()) {
      const wait = Math.ceil((u.locked_until.getTime() - Date.now()) / 1000);
      fail(429, `Trop d'essais. Réessaie dans ${Math.ceil(wait / 60)} min.`, wait);
    }
    const ok = await verifySecret(u?.secret_hash || (await dummy), b.secret);
    if (!u || !ok) {
      if (u) await db.query(
        `UPDATE users SET failed_logins=CASE WHEN failed_logins>=4 THEN 0 ELSE failed_logins+1 END,
           locked_until=CASE WHEN failed_logins>=4 THEN now()+interval '10 minutes' END WHERE id=$1`, [u.id]);
      fail(401, 'Surnom ou secret incorrect.');
    }
    if (u.status !== 'active') fail(403, 'Ce compte est désactivé.');
    await db.query('UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1', [u.id]);
    await db.query('DELETE FROM sessions WHERE expires_at<now()');
    await startSession(db, req, reply, u.id, config.prod);
    return { ok: true };
  });

  app.post('/api/logout', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    await db.query('DELETE FROM sessions WHERE id=$1', [me.sessionId]);
    hub.dropSession(me.sessionId);
    reply.clearCookie(cookieName(config.prod), { path: '/', secure: config.prod });
    return { ok: true };
  });

  app.get('/api/me', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const u = (await db.query('SELECT status_text,bio,avatar_color,avatar_attachment_id,prefs FROM users WHERE id=$1', [me.id])).rows[0];
    const s = await ctx.settings.get();
    return {
      id: me.id, nickname: me.nickname, role: me.role, csrf: me.csrf, permissions: me.permissions,
      status: u.status_text, bio: u.bio, color: u.avatar_color, avatar: u.avatar_attachment_id, prefs: u.prefs,
      limits: { maxFileSize: s.maxFileSize, media: !!ctx.storage, disabledTypes: s.disabledTypes, allowNicknameChange: s.allowNicknameChange },
      vapidPublicKey: config.vapid?.publicKey || null,
    };
  });

  app.patch('/api/me', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const b = parse(z.object({
      nickname: nickname.optional(), status: z.string().max(80).optional(), bio: z.string().trim().max(280).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      avatar: uuid.nullable().optional(),
      prefs: z.object({
        theme: z.enum(['holo', 'ember']), sound: z.boolean(), notify: z.boolean(), push: z.boolean(), presence: z.boolean(),
        dataSaver: z.boolean(), compress: z.boolean(), reduceMotion: z.boolean(), expression: z.string().max(20),
        readReceipts: z.boolean(), hidePreview: z.boolean(), dnd: z.boolean(), soundOpenRoom: z.boolean(),
        soundDm: z.boolean(), soundRoom: z.boolean(), soundMention: z.boolean(), soundActivity: z.boolean(),
        priorityGroupNotifications: z.boolean(),
        volume: z.number().min(0).max(1), quietStart: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/), quietEnd: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/),
      }).partial().optional(),
    }).strict(), req.body);
    if (b.nickname && b.nickname !== me.nickname) {
      if (me.role === 'member' && !(await ctx.settings.get()).allowNicknameChange) fail(403, 'Le changement de surnom est désactivé.');
      const r = await db.query('UPDATE users SET nickname=$1,nickname_key=$2 WHERE id=$3 AND NOT EXISTS(SELECT 1 FROM users WHERE nickname_key=$2 AND id<>$3)',
        [b.nickname, nickKey(b.nickname), me.id]);
      if (!r.rowCount) fail(409, 'Ce surnom est déjà pris.');
    }
    if (b.avatar) {
      const a = await db.query(`SELECT 1 FROM attachments WHERE id=$1 AND user_id=$2 AND purpose='avatar' AND status='ready'`, [b.avatar, me.id]);
      if (!a.rowCount) fail(400, 'Avatar invalide.');
    }
    await db.query(
      `UPDATE users SET status_text=coalesce($2,status_text), bio=coalesce($3,bio), avatar_color=coalesce($4,avatar_color),
         avatar_attachment_id=CASE WHEN $5 THEN $6::uuid ELSE avatar_attachment_id END, prefs=prefs||$7::jsonb WHERE id=$1`,
      [me.id, b.status ?? null, b.bio ?? null, b.color ?? null, b.avatar !== undefined, b.avatar ?? null, JSON.stringify(b.prefs ?? {})]);
    if (b.prefs?.presence !== undefined) hub.setVisible(me.id, b.prefs.presence);
    hub.broadcast('room.updated', {});
    return { ok: true };
  });

  app.post('/api/me/secret', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    limit(`secret:${me.id}`, 5, 600_000);
    const b = parse(z.object({ current: z.string().max(128), next: secret }), req.body);
    const u = (await db.query('SELECT secret_hash FROM users WHERE id=$1', [me.id])).rows[0];
    if (!(await verifySecret(u.secret_hash, b.current))) fail(403, 'Secret actuel incorrect.');
    await db.query('UPDATE users SET secret_hash=$1 WHERE id=$2', [await hashSecret(b.next), me.id]);
    await db.query('DELETE FROM sessions WHERE user_id=$1', [me.id]);
    hub.dropUser(me.id);
    await startSession(db, req, reply, me.id, config.prod);
    return { ok: true };
  });

  app.get('/api/me/sessions', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const { rows } = await db.query('SELECT id,user_agent,created_at,id=$2 AS current FROM sessions WHERE user_id=$1 AND expires_at>now() ORDER BY created_at DESC', [me.id, me.sessionId]);
    return rows;
  });
  app.delete('/api/me/sessions/:id', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const id = parse(uuid, (req.params as any).id);
    const r = await db.query('DELETE FROM sessions WHERE id=$1 AND user_id=$2', [id, me.id]);
    if (r.rowCount) hub.dropSession(id);
    return { ok: true };
  });

  app.post('/api/push', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const b = parse(z.object({ endpoint: z.string().url().max(600), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }), req.body);
    // Seuls les services push des navigateurs sont acceptés (protection contre le SSRF).
    const host = new URL(b.endpoint);
    if (host.protocol !== 'https:' || !/(^|\.)(googleapis\.com|mozilla\.com|windows\.com|apple\.com)$/.test(host.hostname)) fail(400, 'Service push non reconnu.');
    await db.query(`INSERT INTO push_subscriptions(endpoint,user_id,session_id,data) VALUES($1,$2,$3,$4)
      ON CONFLICT(endpoint) DO UPDATE SET user_id=$2,session_id=$3,data=$4`, [b.endpoint, me.id, me.sessionId, b]);
    return { ok: true };
  });
  app.delete('/api/push', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    await db.query('DELETE FROM push_subscriptions WHERE user_id=$1 AND session_id=$2', [me.id, me.sessionId]);
    return { ok: true };
  });
}
