import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Ctx, parse, uuid } from '../app.js';
import { need, type Me } from '../auth.js';
import { tx } from '../db.js';
import { fail } from '../http.js';
import { isEmoji } from '../emoji.js';
import { EXPRESSIONS, STICKERS } from '../shared.js';
import { markDelivered, markRead, receiptStats, recordMessage } from '../notify.js';

export const LINK = /(https?:\/\/|www\.)\S+/i;
const MENTION = /(^|[^\p{L}\p{N}_])@(?=\S)/u;

export async function canAccess(ctx: Ctx, me: Me, roomId: string) {
  const { rows } = await ctx.db.query(
    `SELECT r.*, EXISTS(SELECT 1 FROM room_members m WHERE m.room_id=r.id AND m.user_id=$2) AS joined,
            (r.parent_room_id IS NULL OR EXISTS(SELECT 1 FROM rooms p WHERE p.id=r.parent_room_id AND p.enabled=true)) AS parent_enabled
       FROM rooms r WHERE r.id=$1`, [roomId, me.id]);
  const r = rows[0];
  // 404 identique que la conversation n'existe pas ou soit privée : aucun indice.
  if (!r || (r.kind === 'dm' ? !r.joined : (!r.enabled || !r.parent_enabled))) fail(404, 'Conversation introuvable.');
  return r;
}
async function dmAllowed(ctx: Ctx, me: Me, roomId: string) {
  const { rows } = await ctx.db.query(
    `SELECT 1 FROM room_members rm JOIN blocked_users b ON b.kind='block' AND
       ((b.user_id=rm.user_id AND b.blocked_id=$2) OR (b.user_id=$2 AND b.blocked_id=rm.user_id))
      WHERE rm.room_id=$1 AND rm.user_id<>$2`, [roomId, me.id]);
  if (rows.length) fail(403, 'Messages privés bloqués entre vous.');
}

export async function loadMessages(ctx: Ctx, where: string, params: unknown[], tail: string) {
  const { rows } = await ctx.db.query(
    `SELECT m.id, m.seq, m.room_id, m.user_id, m.client_id, m.body, m.sticker, m.expression, m.reply_to,
            m.created_at, m.edited_at, m.deleted_at, m.pinned_at,
            (SELECT json_build_object('id',q.id,'userId',q.user_id,'body',CASE WHEN q.deleted_at IS NULL THEN left(q.body,140) ELSE NULL END)
               FROM messages q WHERE q.id=m.reply_to) AS quote,
            coalesce((SELECT json_agg(json_build_object('id',a.id,'category',a.category,'filename',a.filename,'mime',a.mime,'size',a.size) ORDER BY a.created_at)
               FROM attachments a WHERE a.message_id=m.id AND a.status='ready'),'[]') AS attachments,
            coalesce((SELECT json_agg(json_build_object('emoji',x.emoji,'count',x.n,'users',x.users)) FROM
               (SELECT emoji, count(*)::int n, array_agg(DISTINCT user_id) users, min(id) o FROM reactions WHERE message_id=m.id GROUP BY emoji ORDER BY o) x),'[]') AS reactions
       FROM messages m WHERE ${where} ${tail}`, params);
  return rows.map((r) => ({ ...r, seq: Number(r.seq), ...(r.deleted_at ? { body: '', sticker: null, attachments: [], reactions: [] } : {}) }));
}
const one = async (ctx: Ctx, id: string) => (await loadMessages(ctx, 'm.id=$1', [id], ''))[0];

export function chatRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, hub, limit } = ctx;
  const id = (req: any) => parse(uuid, req.params.id);
  async function ownMessage(me: Me, messageId: string) {
    const m = (await db.query('SELECT * FROM messages WHERE id=$1 AND deleted_at IS NULL', [messageId])).rows[0];
    if (!m) fail(404, 'Message introuvable.');
    await canAccess(ctx, me, m.room_id);
    return m;
  }
  const publish = async (roomId: string, type: string, messageId: string) => {
    const m = await one(ctx, messageId);
    await hub.toRoom(roomId, type, m);
    return m;
  };

  app.get('/api/bootstrap', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const members = (await db.query(
      `SELECT u.id,u.nickname,u.status_text AS status,u.avatar_color AS color,u.avatar_attachment_id AS avatar,m.role,
              coalesce(nullif(u.prefs->>'expression',''),'auto') AS expression
         FROM users u JOIN group_memberships m ON m.user_id=u.id WHERE m.status<>'removed' ORDER BY lower(u.nickname)`)).rows;
    const rooms = (await db.query(
      `SELECT r.id,r.kind,r.name,r.emoji,r.parent_room_id AS "parentId",
         ra.background_attachment_id AS "backgroundId",ra.background_position AS "backgroundPosition",ra.background_size AS "backgroundSize",
         (SELECT user_id FROM room_members x WHERE x.room_id=r.id AND x.user_id<>$1 LIMIT 1) AS peer,
         (SELECT count(*)::int FROM messages g WHERE g.room_id=r.id AND g.user_id<>$1 AND g.deleted_at IS NULL
            AND g.seq > coalesce((SELECT last_seq FROM message_reads WHERE room_id=r.id AND user_id=$1),0)) AS unread,
         (SELECT json_build_object('body', left(g.body,60), 'at', g.created_at, 'userId', g.user_id)
            FROM messages g WHERE g.room_id=r.id AND g.deleted_at IS NULL ORDER BY g.seq DESC LIMIT 1) AS last
       FROM rooms r LEFT JOIN room_appearance ra ON ra.room_id=r.id
       WHERE ((r.kind<>'dm' AND r.enabled AND (r.parent_room_id IS NULL OR EXISTS(SELECT 1 FROM rooms p WHERE p.id=r.parent_room_id AND p.enabled=true)))
          OR (r.kind='dm' AND EXISTS(SELECT 1 FROM room_members x WHERE x.room_id=r.id AND x.user_id=$1)))
       ORDER BY (r.kind='general') DESC, r.kind DESC, r.parent_room_id NULLS FIRST, r.sort_order, r.created_at, r.name`, [me.id])).rows;
    const levels = (await db.query('SELECT room_id, level FROM room_prefs WHERE user_id=$1', [me.id])).rows;
    const appearance = (await db.query('SELECT global_background_attachment_id AS "globalBackgroundId",background_position AS "globalBackgroundPosition",background_size AS "globalBackgroundSize" FROM app_appearance WHERE singleton=true')).rows[0] || { globalBackgroundId: null, globalBackgroundPosition: 'center', globalBackgroundSize: 'cover' };
    for (const r of rooms) r.level = levels.find((l) => l.room_id === r.id)?.level || 'all';
    await markDelivered(db, hub, me.id);
    const blocks = (await db.query('SELECT blocked_id AS id, kind FROM blocked_users WHERE user_id=$1', [me.id])).rows;
    const stickers = (await db.query(`SELECT id, filename AS name FROM attachments WHERE purpose='sticker' AND status='ready' ORDER BY created_at`)).rows;
    return { groupName: (await ctx.settings.get()).groupName, members, rooms, blocks, stickers, online: hub.online(), appearance };
  });

  app.get('/api/rooms/:id/messages', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const roomId = id(req);
    await canAccess(ctx, me, roomId);
    const q = parse(z.object({ before: z.coerce.number().int().positive().optional(), q: z.string().max(100).optional(), pinned: z.string().optional(), from: z.coerce.number().int().positive().optional() }), req.query);
    const params: unknown[] = [roomId];
    let where = 'm.room_id=$1';
    if (q.before) { params.push(q.before); where += ` AND m.seq<$${params.length}`; }
    if (q.q) { params.push('%' + q.q.replace(/[\\%_]/g, '\\$&') + '%'); where += ` AND m.deleted_at IS NULL AND m.body ILIKE $${params.length}`; }
    if (q.pinned) where += ' AND m.deleted_at IS NULL AND m.pinned_at IS NOT NULL';
    await markDelivered(db, hub, me.id, roomId);
    const own = async (list: any[]) => {
      const stats = new Map((await receiptStats(db, list.filter((m) => m.user_id === me.id).map((m) => m.id))).map(({ id, ...s }) => [id, s]));
      return list.map((m) => (stats.has(m.id) ? { ...m, receipts: stats.get(m.id) } : m));
    };
    // « from » : ouvre la conversation sur un message précis (recherche, activité).
    if (q.from) {
      params.push(Math.max(0, q.from - 1));
      const before = await db.query('SELECT seq FROM messages WHERE room_id=$1 AND seq<=$2 ORDER BY seq DESC OFFSET 15 LIMIT 1', [roomId, params.at(-1)]);
      params[params.length - 1] = Number(before.rows[0]?.seq ?? 0);
      const rows = await loadMessages(ctx, `${where} AND m.seq>$${params.length}`, params, 'ORDER BY m.seq LIMIT 400');
      return { messages: await own(rows), more: !!before.rows.length };
    }
    const rows = await loadMessages(ctx, where, params, 'ORDER BY m.seq DESC LIMIT 41');
    return { messages: await own(rows.slice(0, 40).reverse()), more: rows.length > 40 };
  });

  app.post('/api/rooms/:id/messages', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const roomId = id(req);
    const room = await canAccess(ctx, me, roomId);
    const b = parse(z.object({
      clientId: z.string().min(8).max(64), body: z.string().max(4000).default(''),
      sticker: z.string().max(64).optional(), expression: z.enum(Object.keys(EXPRESSIONS) as [string]).optional(),
      replyTo: uuid.optional(), attachments: z.array(uuid).max(10).default([]),
    }), req.body);
    // Reprise d'envoi : même identifiant client = même message, sans doublon.
    const dup = await db.query('SELECT id FROM messages WHERE user_id=$1 AND client_id=$2 AND room_id=$3', [me.id, b.clientId, roomId]);
    if (dup.rowCount) return one(ctx, dup.rows[0].id);

    const body = b.body.trim();
    if (!body && !b.sticker && !b.attachments.length) fail(400, 'Message vide.');
    if (room.kind === 'dm') { need(me, 'dm'); await dmAllowed(ctx, me, roomId); }
    if (body) need(me, 'send_text');
    if (LINK.test(body)) need(me, 'send_links');
    if (MENTION.test(body)) need(me, 'mention');
    if (b.sticker) {
      need(me, 'send_stickers');
      if (!(STICKERS as readonly string[]).includes(b.sticker)) {
        const s = await db.query(`SELECT 1 FROM attachments WHERE id::text=$1 AND purpose='sticker' AND status='ready'`, [b.sticker]);
        if (!s.rowCount) fail(400, 'Sticker inconnu.');
      }
    }
    if (body && !me.permissions.repeat) {
      const last = await db.query('SELECT body FROM messages WHERE user_id=$1 AND room_id=$2 ORDER BY seq DESC LIMIT 1', [me.id, roomId]);
      if (last.rows[0]?.body === body) need(me, 'repeat');
    }
    if (b.replyTo && !(await db.query('SELECT 1 FROM messages WHERE id=$1 AND room_id=$2', [b.replyTo, roomId])).rowCount) fail(400, 'Réponse invalide.');
    const cfg = await ctx.settings.get();
    limit(`msg:${me.id}`, cfg.messagesPerMinute, 60_000);

    let notified: { user_id: string; kind: string }[] = [];
    const messageId = await tx(db, async (c) => {
      // Sérialise les envois d'une conversation : l'ordre visible suit l'ordre des numéros.
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [roomId]);
      const r = await c.query(
        `INSERT INTO messages(room_id,user_id,client_id,body,sticker,expression,reply_to) VALUES($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT(user_id,client_id) DO NOTHING RETURNING id`,
        [roomId, me.id, b.clientId, body, b.sticker ?? null, b.expression ?? null, b.replyTo ?? null]);
      if (!r.rowCount) fail(409, 'Identifiant de message déjà utilisé.');
      if (b.attachments.length) {
        const a = await c.query(
          `UPDATE attachments SET message_id=$1 WHERE id=ANY($2) AND user_id=$3 AND room_id=$4 AND status='ready' AND message_id IS NULL AND purpose='message' RETURNING id`,
          [r.rows[0].id, b.attachments, me.id, roomId]);
        if (a.rowCount !== new Set(b.attachments).size) fail(400, 'Pièce jointe invalide.');
      }
      notified = await recordMessage(c, { messageId: r.rows[0].id, roomId, kind: room.kind, senderId: me.id, body, replyTo: b.replyTo });
      return r.rows[0].id as string;
    });
    const message = await publish(roomId, 'message.created', messageId);
    for (const n of notified) hub.toUser(n.user_id, 'notification.new', { kind: n.kind, roomId, messageId, actorId: me.id });
    void hub.push(roomId, me.id, room.kind === 'dm' ? `Message privé de ${me.nickname}` : `${me.nickname} — ${room.name}`,
      notified.filter((n) => n.kind !== 'dm').map((n) => n.user_id)).catch(() => {});
    return { ...message, receipts: (await receiptStats(db, [messageId]))[0] };
  });

  app.patch('/api/messages/:id', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const m = await ownMessage(me, id(req));
    if (m.user_id !== me.id) fail(403, 'Tu ne peux modifier que tes messages.');
    need(me, 'edit_own'); need(me, 'send_text');
    const b = parse(z.object({ body: z.string().trim().min(1).max(4000) }), req.body);
    if (LINK.test(b.body)) need(me, 'send_links');
    if (MENTION.test(b.body)) need(me, 'mention');
    await db.query('UPDATE messages SET body=$1, edited_at=now() WHERE id=$2', [b.body, m.id]);
    return publish(m.room_id, 'message.updated', m.id);
  });

  app.delete('/api/messages/:id', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const m = await ownMessage(me, id(req));
    if (m.user_id === me.id) need(me, 'delete_own');
    else {
      need(me, 'delete_any');
      const target = (await db.query('SELECT role FROM group_memberships WHERE user_id=$1', [m.user_id])).rows[0];
      if (target?.role === 'owner') fail(403, 'Impossible de supprimer un message du propriétaire.');
      await ctx.audit(me.id, 'message.delete', m.id);
    }
    await db.query('UPDATE messages SET deleted_at=now(), pinned_at=NULL WHERE id=$1', [m.id]);
    await ctx.db.query(`UPDATE attachments SET status='deleted' WHERE message_id=$1`, [m.id]).then(async () => {
      const files = await db.query('SELECT object_key FROM attachments WHERE message_id=$1', [m.id]);
      for (const f of files.rows) await ctx.storage?.remove(f.object_key).catch(() => {});
    });
    return publish(m.room_id, 'message.deleted', m.id);
  });

  app.post('/api/messages/:id/pin', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    need(me, 'pin');
    const m = await ownMessage(me, id(req));
    await db.query('UPDATE messages SET pinned_at=CASE WHEN pinned_at IS NULL THEN now() END WHERE id=$1', [m.id]);
    return publish(m.room_id, 'message.updated', m.id);
  });

  const reaction = z.object({ emoji: z.string().max(40).refine(isEmoji, 'emoji') });
  app.post('/api/messages/:id/reactions', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    need(me, 'react');
    const m = await ownMessage(me, id(req));
    limit(`react:${me.id}`, 90, 60_000);
    const b = parse(reaction, req.body);
    await db.query('INSERT INTO reactions(message_id,user_id,emoji) VALUES($1,$2,$3)', [m.id, me.id, b.emoji]);
    if (m.user_id !== me.id) {
      // Dédupliqué : une activité par personne et par message, même après plusieurs réactions.
      const n = await db.query(
        `INSERT INTO notifications(user_id,actor_id,kind,room_id,message_id,emoji)
           SELECT $1,$2,'reaction',$3,$4,$5
            WHERE NOT EXISTS(SELECT 1 FROM blocked_users WHERE user_id=$1 AND blocked_id=$2)
              AND coalesce((SELECT level FROM room_prefs WHERE room_id=$3 AND user_id=$1),'all')<>'none'
         ON CONFLICT DO NOTHING`, [m.user_id, me.id, m.room_id, m.id, b.emoji]);
      if (n.rowCount) hub.toUser(m.user_id, 'notification.new', { kind: 'reaction', roomId: m.room_id, messageId: m.id, actorId: me.id });
    }
    const updated = await one(ctx, m.id);
    await hub.toRoom(m.room_id, 'reaction.added', { ...updated, actorId: me.id, reactionEmoji: b.emoji });
    return updated;
  });
  app.delete('/api/messages/:id/reactions', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const m = await ownMessage(me, id(req));
    const b = parse(reaction, req.query);
    await db.query('DELETE FROM reactions WHERE id=(SELECT max(id) FROM reactions WHERE message_id=$1 AND user_id=$2 AND emoji=$3)', [m.id, me.id, b.emoji]);
    return publish(m.room_id, 'reaction.removed', m.id);
  });

  app.post('/api/rooms/:id/read', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const roomId = id(req);
    await canAccess(ctx, me, roomId);
    const b = parse(z.object({ seq: z.number().int().nonnegative() }), req.body);
    await db.query(`INSERT INTO message_reads(room_id,user_id,last_seq) VALUES($1,$2,$3)
      ON CONFLICT(room_id,user_id) DO UPDATE SET last_seq=greatest(message_reads.last_seq,$3)`, [roomId, me.id, b.seq]);
    await markRead(db, hub, me.id, roomId, b.seq);
    return { ok: true };
  });
  app.post('/api/dm/:id', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    need(me, 'dm');
    const peer = id(req);
    if (peer === me.id) fail(400, 'Impossible de se parler à soi-même.');
    const ok = await db.query(`SELECT 1 FROM group_memberships WHERE user_id=$1 AND status='active'`, [peer]);
    if (!ok.rowCount) fail(404, 'Membre introuvable.');
    const key = [me.id, peer].sort().join(':');
    const roomId = await tx(db, async (c) => {
      const r = await c.query(`INSERT INTO rooms(kind,name,dm_key) VALUES('dm','DM',$1) ON CONFLICT(dm_key) DO UPDATE SET dm_key=$1 RETURNING id`, [key]);
      await c.query('INSERT INTO room_members VALUES($1,$2),($1,$3) ON CONFLICT DO NOTHING', [r.rows[0].id, me.id, peer]);
      return r.rows[0].id;
    });
    return { roomId };
  });

  app.put('/api/blocks/:id', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const other = id(req);
    const b = parse(z.object({ kind: z.enum(['block', 'mute']).nullable() }), req.body);
    await db.query('DELETE FROM blocked_users WHERE user_id=$1 AND blocked_id=$2', [me.id, other]);
    if (b.kind && other !== me.id) await db.query('INSERT INTO blocked_users VALUES($1,$2,$3)', [me.id, other, b.kind]);
    return { ok: true };
  });

  app.post('/api/messages/:id/report', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const m = await ownMessage(me, id(req));
    limit(`report:${me.id}`, 10, 600_000);
    const b = parse(z.object({ reason: z.string().trim().min(1).max(500) }), req.body);
    await db.query('INSERT INTO reports(reporter_id,message_id,reason) VALUES($1,$2,$3)', [me.id, m.id, b.reason]);
    return { ok: true };
  });
}
