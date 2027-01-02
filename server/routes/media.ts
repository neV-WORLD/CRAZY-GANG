import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Ctx, parse, uuid } from '../app.js';
import { need, type Me } from '../auth.js';
import { tx } from '../db.js';
import { fail } from '../http.js';
import { CATEGORY_PERMISSION, contentMatches, declare, type Category } from '../files.js';
import { PART_SIZE } from '../storage.js';
import { canAccess } from './chat.js';

export function mediaRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, limit, hub } = ctx;
  const storage = () => ctx.storage ?? fail(503, "Le stockage des médias n'est pas encore configuré.");
  const id = (req: any) => parse(uuid, req.params.id);
  const mine = async (me: Me, attachmentId: string) => {
    const a = (await db.query(`SELECT * FROM attachments WHERE id=$1 AND user_id=$2 AND status='uploading'`, [attachmentId, me.id])).rows[0];
    if (!a) fail(404, 'Envoi introuvable.');
    return { ...a, size: Number(a.size) };
  };
  const discard = async (a: { id: string; object_key: string; upload_id: string | null }) => {
    await db.query('DELETE FROM attachments WHERE id=$1', [a.id]);
    if (a.upload_id) await storage().abort(a.object_key, a.upload_id).catch(() => {});
    await storage().remove(a.object_key).catch(() => {});
  };
  async function allow(me: Me, category: Category, ext: string) {
    need(me, CATEGORY_PERMISSION[category]);
    if ((await ctx.settings.get()).disabledTypes.includes(ext)) fail(403, `Le type .${ext} est désactivé par l'administration.`);
  }

  app.post('/api/uploads', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const s = storage();
    limit(`upload:${me.id}`, 60, 600_000);
    const b = parse(z.object({
      filename: z.string().min(1).max(180).regex(/^[^\\/\x00-\x1f]+$/), size: z.number().int().positive(),
      purpose: z.enum(['message', 'avatar', 'sticker', 'background']).default('message'), roomId: uuid.optional(), voice: z.boolean().default(false),
    }), req.body);
    const t = declare(b.filename, b.voice);
    if (!t) return fail(415, "Ce type de fichier n'est pas accepté.");
    if (b.purpose === 'message') {
      if (!b.roomId) fail(400, 'Conversation manquante.');
      const room = await canAccess(ctx, me, b.roomId!);
      if (room.kind === 'dm') need(me, 'dm');
      await allow(me, t.category, t.ext);
    } else {
      if (!['image', 'gif'].includes(t.category)) fail(415, 'Une image est attendue.');
      const maxImageSize = b.purpose === 'background' ? 8e6 : 2e6;
      if (b.size > maxImageSize) fail(413, `Maximum ${maxImageSize / 1e6} Mo pour cette image.`);
      if (b.purpose === 'sticker' || b.purpose === 'background') {
        if (me.role === 'member') fail(403, 'Réservé à l’administration.');
        need(me, 'manage_rooms');
      }
    }
    // Envois abandonnés depuis plus de 24 h : libère le quota.
    for (const old of (await db.query(`SELECT * FROM attachments WHERE (status='uploading' OR (status='ready' AND message_id IS NULL AND purpose='message'))
        AND created_at<now()-interval '24 hours' LIMIT 20`)).rows) await discard(old);
    const cfg = await ctx.settings.get();
    if (b.size > cfg.maxFileSize) fail(413, `Fichier trop volumineux (maximum ${Math.floor(cfg.maxFileSize / 1e6)} Mo).`);

    const attachmentId = await tx(db, async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(727003)');
      const used = Number((await c.query(`SELECT coalesce(sum(size),0) s FROM attachments WHERE status<>'deleted'`)).rows[0].s);
      if (used + b.size > cfg.storageLimit) fail(507, 'Quota de stockage du groupe atteint : envoi bloqué (aucun dépassement payant).');
      const key = `${b.purpose}/${randomUUID()}.${t.ext}`;
      const r = await c.query(
        `INSERT INTO attachments(user_id,room_id,purpose,category,object_key,filename,mime,size) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [me.id, b.purpose === 'message' ? b.roomId : null, b.purpose, t.category, key, b.filename, t.mime, b.size]);
      return r.rows[0].id as string;
    });
    const a = await mine(me, attachmentId);
    try {
      await db.query('UPDATE attachments SET upload_id=$1 WHERE id=$2', [await s.create(a.object_key, a.mime), a.id]);
    } catch (e) { await db.query('DELETE FROM attachments WHERE id=$1', [a.id]); throw e; }
    return { id: a.id, partSize: PART_SIZE, parts: Math.ceil(b.size / PART_SIZE) };
  });

  // Reprise : indique les segments déjà reçus.
  app.get('/api/uploads/:id', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const a = await mine(me, id(req));
    const done = await storage().parts(a.object_key, a.upload_id);
    return { id: a.id, size: a.size, partSize: PART_SIZE, parts: Math.ceil(a.size / PART_SIZE), done: done.map((p) => p.n) };
  });

  app.post('/api/uploads/:id/parts/:n', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const a = await mine(me, id(req));
    const total = Math.ceil(a.size / PART_SIZE);
    const n = parse(z.coerce.number().int().min(1).max(total), (req.params as any).n);
    const length = n === total ? a.size - PART_SIZE * (total - 1) : PART_SIZE;
    return { url: await storage().partUrl(a.object_key, a.upload_id, n, length), length };
  });

  app.post('/api/uploads/:id/complete', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const s = storage();
    const a = await mine(me, id(req));
    if (a.purpose === 'message') { await canAccess(ctx, me, a.room_id); await allow(me, a.category, a.object_key.split('.').pop()!); }
    if (a.purpose === 'background') {
      if (me.role === 'member') fail(403, 'Réservé à l’administration.');
      need(me, 'manage_rooms');
    }
    const parts = await s.parts(a.object_key, a.upload_id);
    const total = parts.reduce((n, p) => n + p.size, 0);
    if (total > a.size) { await discard(a); fail(413, 'Taille réelle supérieure à la taille annoncée.'); }
    if (total < a.size || parts.length !== Math.ceil(a.size / PART_SIZE)) fail(409, 'Envoi incomplet : reprends le téléversement.');
    await s.complete(a.object_key, a.upload_id, parts.sort((x, y) => x.n - y.n));
    await db.query('UPDATE attachments SET upload_id=NULL WHERE id=$1', [a.id]);
    const real = await s.size(a.object_key);
    const head = await s.range(a.object_key, 0, Math.min(real, 128 * 1024) - 1);
    const tail = await s.range(a.object_key, Math.max(0, real - 128 * 1024), real - 1);
    if (real !== a.size || !(await contentMatches(a.object_key.split('.').pop()!, head, tail))) {
      await discard({ ...a, upload_id: null });
      fail(415, "Le contenu du fichier ne correspond pas à son extension : envoi refusé.");
    }
    await db.query(`UPDATE attachments SET status='ready' WHERE id=$1`, [a.id]);
    if (a.purpose === 'sticker') { await ctx.audit(me.id, 'sticker.add', a.id); hub.broadcast('room.updated', {}); }
    if (a.purpose === 'background') await ctx.audit(me.id, 'background.upload', a.id);
    hub.toUser(me.id, 'attachment.ready', { id: a.id });
    return { id: a.id, category: a.category, filename: a.filename, mime: a.mime, size: a.size };
  });

  app.delete('/api/uploads/:id', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const a = (await db.query(`SELECT * FROM attachments WHERE id=$1 AND user_id=$2 AND message_id IS NULL AND purpose='message'`, [id(req), me.id])).rows[0];
    if (a) await discard(a);
    return { ok: true };
  });

  app.get('/api/files/:id', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const a = (await db.query(
      `SELECT a.*, m.deleted_at FROM attachments a LEFT JOIN messages m ON m.id=a.message_id WHERE a.id=$1 AND a.status='ready'`, [id(req)])).rows[0];
    if (!a || a.deleted_at) fail(404, 'Fichier introuvable.');
    if (a.purpose === 'message') {
      if (!a.message_id && a.user_id !== me.id) fail(404, 'Fichier introuvable.');
      await canAccess(ctx, me, a.room_id);
    }
    const inline = a.category !== 'document' && !(req.query as any).download;
    return reply.redirect(await storage().downloadUrl(a.object_key, a.filename, a.mime, inline), 302);
  });
}
