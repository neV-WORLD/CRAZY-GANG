import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Ctx, parse, uuid } from '../app.js';
import { fail } from '../http.js';
import { canAccess } from './chat.js';

/** Conversations visibles par $1 : salons actifs et ses propres messages privés. */
const VISIBLE = `(r.kind<>'dm' AND r.enabled) OR (r.kind='dm' AND EXISTS(SELECT 1 FROM room_members x WHERE x.room_id=r.id AND x.user_id=$1))`;

export function socialRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, hub, limit } = ctx;
  const id = (req: any) => parse(uuid, req.params.id);

  app.get('/api/messages/:id/info', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const m = (await db.query('SELECT id,room_id,user_id,created_at FROM messages WHERE id=$1 AND deleted_at IS NULL', [id(req)])).rows[0];
    if (!m) fail(404, 'Message introuvable.');
    await canAccess(ctx, me, m.room_id);
    if (m.user_id !== me.id) fail(403, 'Seul l’auteur voit les informations de son message.');
    const people = (await db.query(
      `SELECT r.user_id AS "userId", r.delivered_at AS "deliveredAt", r.read_at AS "readAt",
              coalesce((u.prefs->>'readReceipts')::boolean,true) AS "sharesReads"
         FROM message_receipts r JOIN users u ON u.id=r.user_id WHERE r.message_id=$1 ORDER BY lower(u.nickname)`, [m.id])).rows;
    return { sentAt: m.created_at, people };
  });

  app.get('/api/notifications', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const { rows } = await db.query(
      `SELECT n.id::int, n.kind, n.room_id AS "roomId", n.message_id AS "messageId", m.seq::int AS seq, n.actor_id AS "actorId", n.emoji,
              n.created_at AS at, n.read_at IS NOT NULL AS read,
              CASE WHEN m.deleted_at IS NULL AND coalesce((u.prefs->>'hidePreview')::boolean,false)=false THEN left(m.body,100) END AS preview
         FROM notifications n JOIN messages m ON m.id=n.message_id JOIN rooms r ON r.id=n.room_id JOIN users u ON u.id=n.user_id
        WHERE n.user_id=$1 AND (${VISIBLE}) ORDER BY n.id DESC LIMIT 60`, [me.id]);
    const unread = (await db.query(
      `SELECT count(*)::int AS n FROM notifications n JOIN rooms r ON r.id=n.room_id WHERE n.user_id=$1 AND n.read_at IS NULL AND (${VISIBLE})`, [me.id])).rows[0].n;
    return { items: rows, unread };
  });

  app.post('/api/notifications/read', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const b = parse(z.object({ ids: z.array(z.number().int().positive()).max(100).optional() }), req.body);
    await db.query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL AND ($2::bigint[] IS NULL OR id=ANY($2))', [me.id, b.ids ?? null]);
    hub.toUser(me.id, 'notification.changed', {});
    return { ok: true };
  });

  app.put('/api/rooms/:id/prefs', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const roomId = id(req);
    await canAccess(ctx, me, roomId);
    const b = parse(z.object({ level: z.enum(['all', 'mentions', 'none']) }), req.body);
    await db.query('INSERT INTO room_prefs VALUES($1,$2,$3) ON CONFLICT(room_id,user_id) DO UPDATE SET level=$3', [roomId, me.id, b.level]);
    hub.toUser(me.id, 'room.updated', {});
    return { ok: true };
  });

  app.get('/api/rooms/:id/media', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const roomId = id(req);
    await canAccess(ctx, me, roomId);
    return (await db.query(
      `SELECT a.id,a.category,a.filename,a.mime,a.size::float8 AS size, m.seq::int AS seq, m.id AS "messageId"
         FROM attachments a JOIN messages m ON m.id=a.message_id
        WHERE m.room_id=$1 AND m.deleted_at IS NULL AND a.status='ready' ORDER BY m.seq DESC LIMIT 60`, [roomId])).rows;
  });

  app.get('/api/search', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    limit(`search:${me.id}`, 60, 60_000);
    const q = parse(z.object({ q: z.string().trim().min(2).max(100) }), req.query).q;
    const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
    return (await db.query(
      `SELECT m.id, m.seq::int AS seq, m.room_id AS "roomId", m.user_id AS "userId", m.created_at AS at, left(m.body,160) AS body,
              (SELECT filename FROM attachments a WHERE a.message_id=m.id AND a.status='ready' AND a.filename ILIKE $2 LIMIT 1) AS file
         FROM messages m JOIN rooms r ON r.id=m.room_id
        WHERE (${VISIBLE}) AND m.deleted_at IS NULL
          AND (m.body ILIKE $2 OR EXISTS(SELECT 1 FROM attachments a WHERE a.message_id=m.id AND a.status='ready' AND a.filename ILIKE $2))
        ORDER BY m.seq DESC LIMIT 40`, [me.id, like])).rows;
  });
}
