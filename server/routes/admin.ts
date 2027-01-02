import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { type Ctx, parse, uuid } from '../app.js';
import { need, permissionsFor, sha, token, type Me } from '../auth.js';
import { fail } from '../http.js';
import { PERMISSIONS, type Permission } from '../shared.js';

export function adminRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, hub, audit } = ctx;
  const id = (req: any) => parse(uuid, req.params.id);
  async function staff(req: FastifyRequest, reply: FastifyReply, p?: Permission) {
    const me = await ctx.auth(req, reply);
    if (me.role === 'member') fail(403, 'Réservé à l’administration.');
    if (p) need(me, p);
    return me;
  }
  const owner = async (req: FastifyRequest, reply: FastifyReply) => {
    const me = await ctx.auth(req, reply);
    if (me.role !== 'owner') fail(403, 'Réservé au propriétaire.');
    return me;
  };
  // Hiérarchie : on n'agit que sur un rang strictement inférieur au sien.
  async function target(me: Me, userId: string) {
    const t = (await db.query('SELECT m.role,m.status,r.rank FROM group_memberships m JOIN roles r ON r.name=m.role WHERE user_id=$1', [userId])).rows[0];
    if (!t) fail(404, 'Membre introuvable.');
    const mine = me.role === 'owner' ? 3 : 2;
    if (userId === me.id || t.rank >= mine) fail(403, 'Ta hiérarchie ne permet pas cette action.');
    return t;
  }

  app.get('/api/admin/overview', async (req, reply) => {
    const me = await staff(req, reply);
    const members = (await db.query(
      `SELECT u.id,u.nickname,m.role,m.status,(SELECT count(*)::int FROM sessions s WHERE s.user_id=u.id AND s.expires_at>now()) AS sessions
         FROM users u JOIN group_memberships m ON m.user_id=u.id ORDER BY lower(u.nickname)`)).rows;
    for (const m of members) m.permissions = await permissionsFor(db, m.id, m.role);
    const invitations = (await db.query(
      `SELECT i.id,i.label,i.expires_at,u.nickname AS "resetFor",
         CASE WHEN used_at IS NOT NULL THEN 'utilisée' WHEN revoked_at IS NOT NULL THEN 'révoquée' WHEN expires_at<now() THEN 'expirée' ELSE 'active' END AS state
         FROM invitations i LEFT JOIN users u ON u.id=i.target_user_id ORDER BY i.created_at DESC LIMIT 50`)).rows;
    const usage = (await db.query(`SELECT coalesce(sum(size),0)::float8 AS bytes, count(*)::int AS files FROM attachments WHERE status<>'deleted'`)).rows[0];
    const stats = (await db.query(
      `SELECT pg_database_size(current_database())::float8 AS "dbBytes", (SELECT count(*)::int FROM messages) AS messages,
              (SELECT count(*)::int FROM messages WHERE created_at>now()-interval '24 hours') AS "messages24h"`)).rows[0];
    const rooms = (await db.query(`SELECT r.id,r.kind,r.name,r.emoji,r.enabled,r.parent_room_id AS "parentId",ra.background_attachment_id AS "backgroundId",
              ra.background_position AS "backgroundPosition",ra.background_size AS "backgroundSize"
         FROM rooms r LEFT JOIN room_appearance ra ON ra.room_id=r.id WHERE r.kind<>'dm' ORDER BY r.kind,r.parent_room_id NULLS FIRST,r.sort_order,r.created_at,r.name`)).rows;
    const logs = (await db.query(
      `SELECT l.action,l.target,l.details,l.created_at,u.nickname AS actor FROM admin_audit_logs l LEFT JOIN users u ON u.id=l.actor_id ORDER BY l.id DESC LIMIT 100`)).rows;
    const reports = (await db.query(
      `SELECT p.id,p.reason,p.created_at,u.nickname AS reporter,m.id AS "messageId",a.nickname AS author,
         CASE WHEN r.kind='dm' OR m.deleted_at IS NOT NULL THEN NULL ELSE left(m.body,200) END AS excerpt
         FROM reports p JOIN users u ON u.id=p.reporter_id JOIN messages m ON m.id=p.message_id
         JOIN rooms r ON r.id=m.room_id JOIN users a ON a.id=m.user_id WHERE p.resolved_at IS NULL ORDER BY p.created_at DESC`)).rows;
    const files = (await db.query(
      `SELECT a.id,a.filename,a.size::float8,a.category,u.nickname AS author FROM attachments a JOIN users u ON u.id=a.user_id
         LEFT JOIN rooms r ON r.id=a.room_id WHERE a.status='ready' AND (r.id IS NULL OR r.kind<>'dm') ORDER BY a.size DESC LIMIT 30`)).rows;
    return { role: me.role, members, invitations, usage, stats, rooms, logs, reports, files, settings: await ctx.settings.get(),
      hardLimits: { storage: ctx.config.storageHardLimit, file: ctx.config.fileHardLimit }, errors: hub.errors, online: hub.online().length };
  });

  app.post('/api/admin/invitations', async (req, reply) => {
    const me = await staff(req, reply, 'manage_members');
    const b = parse(z.object({ label: z.string().max(60).default(''), hours: z.number().int().min(1).max(720).default(72), userId: uuid.optional() }), req.body);
    if (b.userId) await target(me, b.userId);
    const t = token();
    await db.query(`INSERT INTO invitations(token_hash,label,created_by,target_user_id,expires_at) VALUES($1,$2,$3,$4,now()+make_interval(hours=>$5))`,
      [sha(t), b.label, me.id, b.userId ?? null, b.hours]);
    await audit(me.id, b.userId ? 'access.reset' : 'invitation.create', b.userId || b.label);
    // Le jeton est placé après « # » : il n'est jamais envoyé au serveur dans l'URL ni journalisé.
    return { token: t, path: `/#invite=${t}` };
  });
  app.delete('/api/admin/invitations/:id', async (req, reply) => {
    const me = await staff(req, reply, 'manage_members');
    await db.query('UPDATE invitations SET revoked_at=now() WHERE id=$1 AND used_at IS NULL', [id(req)]);
    await audit(me.id, 'invitation.revoke', id(req));
    return { ok: true };
  });

  app.patch('/api/admin/members/:id', async (req, reply) => {
    const me = await staff(req, reply, 'manage_members');
    const userId = id(req);
    await target(me, userId);
    const b = parse(z.object({
      status: z.enum(['active', 'suspended', 'removed']).optional(), role: z.enum(['admin', 'member']).optional(),
      permissions: z.record(z.string(), z.boolean()).optional(),
    }).strict(), req.body);
    if (b.role) {
      if (me.role !== 'owner') fail(403, 'Seul le propriétaire attribue les rôles.');
      await db.query('UPDATE group_memberships SET role=$1 WHERE user_id=$2', [b.role, userId]);
    }
    if (b.status) {
      await db.query('UPDATE group_memberships SET status=$1 WHERE user_id=$2', [b.status, userId]);
      if (b.status !== 'active') await db.query('DELETE FROM sessions WHERE user_id=$1', [userId]);
    }
    for (const [p, allowed] of Object.entries(b.permissions || {})) {
      if (!(p in PERMISSIONS)) fail(400, 'Permission inconnue.');
      // Un administrateur ne peut pas distribuer un droit qu'il n'a pas lui-même.
      if (allowed && !me.permissions[p as Permission]) fail(403, 'Tu ne possèdes pas ce droit.');
      await db.query('INSERT INTO member_permissions VALUES($1,$2,$3) ON CONFLICT(user_id,permission) DO UPDATE SET allowed=$3', [userId, p, allowed]);
    }
    await audit(me.id, 'member.update', userId, b);
    if (b.status && b.status !== 'active') hub.dropUser(userId);
    else hub.toUser(userId, 'permission.updated', {});
    hub.broadcast('room.updated', {});
    return { ok: true };
  });
  app.delete('/api/admin/members/:id/sessions', async (req, reply) => {
    const me = await staff(req, reply, 'manage_members');
    await target(me, id(req));
    await db.query('DELETE FROM sessions WHERE user_id=$1', [id(req)]);
    hub.dropUser(id(req));
    await audit(me.id, 'sessions.revoke', id(req));
    return { ok: true };
  });

  // Noms Unicode libres ; les commandes et contrôles bidirectionnels sont rejetés.
  const displayName = z.string().transform((value) => value.normalize('NFC').trim())
    .refine((value) => { const n = Array.from(value).length; return n >= 2 && n <= 40; }, 'Le nom doit compter de 2 à 40 caractères.')
    .refine((value) => !/[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u.test(value), 'Les caractères de contrôle ne sont pas autorisés.')
    .refine((value) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(value), 'Le nom doit contenir au moins un caractère visible.');
  const roomBody = z.object({ name: displayName, emoji: z.string().min(1).max(8), enabled: z.boolean() });
  app.post('/api/admin/rooms', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const b = parse(z.object({ name: displayName, emoji: z.string().min(1).max(8).optional(), parentRoomId: uuid.nullable().optional() }).strict(), req.body);
    if (b.parentRoomId) {
      const parent = (await db.query(`SELECT id FROM rooms WHERE id=$1 AND kind='theme' AND parent_room_id IS NULL AND enabled=true`, [b.parentRoomId])).rows[0];
      if (!parent) fail(400, 'Choisis un salon parent actif de premier niveau.');
    }
    await db.query(`INSERT INTO rooms(kind,name,emoji,parent_room_id) VALUES('theme',$1,$2,$3)`, [b.name, b.emoji || '💬', b.parentRoomId ?? null]);
    await audit(me.id, 'room.create', b.name);
    hub.broadcast('room.updated', {});
    return { ok: true };
  });
  app.patch('/api/admin/rooms/:id', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const b = parse(roomBody.partial().extend({ parentRoomId: uuid.nullable().optional() }).strict(), req.body);
    if (b.parentRoomId) {
      const parent = (await db.query(`SELECT id FROM rooms WHERE id=$1 AND kind='theme' AND parent_room_id IS NULL AND id<>$2 AND enabled=true`, [b.parentRoomId, id(req)])).rows[0];
      if (!parent) fail(400, 'Choisis un salon parent actif de premier niveau.');
    }
    await db.query(`UPDATE rooms SET name=coalesce($2,name), emoji=coalesce($3,emoji), enabled=coalesce($4,enabled),
        parent_room_id=CASE WHEN $5::boolean THEN $6::uuid ELSE parent_room_id END
        WHERE id=$1 AND kind='theme'`,
      [id(req), b.name ?? null, b.emoji ?? null, b.enabled ?? null, b.parentRoomId !== undefined, b.parentRoomId ?? null]);
    await audit(me.id, 'room.update', id(req), b);
    hub.broadcast('room.updated', {});
    return { ok: true };
  });

  app.delete('/api/admin/rooms/:id', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const roomId = id(req);
    const room = (await db.query(`SELECT id FROM rooms WHERE id=$1 AND kind='theme'`, [roomId])).rows[0];
    if (!room) fail(404, 'Salon introuvable.');
    const children = await db.query('SELECT 1 FROM rooms WHERE parent_room_id=$1 LIMIT 1', [roomId]);
    if (children.rowCount) fail(409, 'Supprime ou déplace d’abord les sous-salons.');
    const messages = await db.query('SELECT 1 FROM messages WHERE room_id=$1 LIMIT 1', [roomId]);
    if (messages.rowCount) fail(409, 'Ce salon contient des messages : ferme-le pour conserver son historique.');
    await db.query('DELETE FROM rooms WHERE id=$1', [roomId]);
    await audit(me.id, 'room.delete', roomId);
    hub.broadcast('room.updated', {});
    return { ok: true };
  });

  app.patch('/api/admin/settings', async (req, reply) => {
    const me = await owner(req, reply);
    const b = parse(z.object({
      storageLimit: z.number().int().positive().max(ctx.config.storageHardLimit), maxFileSize: z.number().int().positive().max(ctx.config.fileHardLimit),
      groupName: displayName,
      messagesPerMinute: z.number().int().min(20).max(600), disabledTypes: z.array(z.string().max(5)).max(30), allowNicknameChange: z.boolean(),
    }).partial().strict(), req.body);
    for (const [k, v] of Object.entries(b)) await ctx.settings.set(k, v);
    await audit(me.id, 'settings.update', '', b);
    hub.broadcast('permission.updated', {});
    if (b.groupName !== undefined) hub.broadcast('room.updated', {});
    return { ok: true };
  });

  app.delete('/api/admin/files/:id', async (req, reply) => {
    const me = await staff(req, reply, 'delete_any');
    const a = (await db.query(`SELECT a.* FROM attachments a LEFT JOIN rooms r ON r.id=a.room_id WHERE a.id=$1 AND (r.id IS NULL OR r.kind<>'dm')`, [id(req)])).rows[0];
    if (!a) fail(404, 'Fichier introuvable.');
    if ((await db.query(`SELECT 1 FROM group_memberships WHERE user_id=$1 AND role='owner'`, [a.user_id])).rowCount && me.role !== 'owner') fail(403, 'Fichier du propriétaire.');
    await ctx.storage?.remove(a.object_key);
    await db.query(`UPDATE attachments SET status='deleted' WHERE id=$1`, [a.id]);
    await audit(me.id, 'file.delete', a.id);
    hub.broadcast('room.updated', {});
    return { ok: true };
  });
  app.post('/api/admin/reports/:id/resolve', async (req, reply) => {
    const me = await staff(req, reply);
    await db.query('UPDATE reports SET resolved_at=now() WHERE id=$1', [id(req)]);
    await audit(me.id, 'report.resolve', id(req));
    return { ok: true };
  });

  app.get('/api/admin/export', async (req, reply) => {
    const me = await owner(req, reply);
    const q = async (sql: string) => (await db.query(sql)).rows;
    await audit(me.id, 'data.export');
    reply.header('content-disposition', 'attachment; filename="crazy-gang-export.json"');
    // Exclus volontairement : secrets, sessions, jetons et messages privés.
    return {
      exportedAt: new Date().toISOString(),
      members: await q('SELECT u.id,u.nickname,u.status_text,u.created_at,m.role,m.status FROM users u JOIN group_memberships m ON m.user_id=u.id'),
      rooms: await q(`SELECT id,kind,name,emoji,enabled FROM rooms WHERE kind<>'dm'`),
      messages: await q(`SELECT m.id,m.room_id,m.user_id,m.body,m.sticker,m.created_at,m.edited_at FROM messages m JOIN rooms r ON r.id=m.room_id
        WHERE r.kind<>'dm' AND m.deleted_at IS NULL ORDER BY m.seq`),
      attachments: await q(`SELECT a.id,a.message_id,a.filename,a.mime,a.size,a.object_key FROM attachments a JOIN rooms r ON r.id=a.room_id WHERE r.kind<>'dm' AND a.status='ready'`),
      settings: await q('SELECT key,value FROM app_settings'),
    };
  });
}
