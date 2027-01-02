import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { type Ctx, parse, uuid } from '../app.js';
import { need, sha, token, type Me } from '../auth.js';
import { tx } from '../db.js';
import { fail } from '../http.js';

const displayText = (max: number, min = 1) => z.string().transform((v) => v.normalize('NFC').trim())
  .refine((v) => v.length >= min && v.length <= max, `Le texte doit compter de ${min} à ${max} caractères.`)
  .refine((v) => !/[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u.test(v), 'Caractères de contrôle interdits.');

function decodeXml(value: string) {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, ' ').trim();
}
function xmlField(block: string, tag: string) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(re);
  return match ? decodeXml(match[1]) : '';
}
function xmlLink(block: string) {
  const normal = xmlField(block, 'link');
  if (normal) return normal;
  const href = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);
  return href ? decodeXml(href[1]) : '';
}

export function communityRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, hub, limit, audit } = ctx;
  const id = (req: any) => parse(uuid, req.params.id);
  const staff = async (req: FastifyRequest, reply: FastifyReply, permission: 'manage_rooms' | 'manage_members' = 'manage_rooms') => {
    const me = await ctx.auth(req, reply);
    if (me.role === 'member') fail(403, 'Réservé à l’administration.');
    need(me, permission);
    return me;
  };
  const SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000';
  const generalRoom = async () => (await db.query(`SELECT id FROM rooms WHERE kind='general' LIMIT 1`)).rows[0]?.id as string | undefined;
  const announcePublished = async (post: { id: string; kind: string; title: string; roomId?: string | null }) => {
    const roomId = post.roomId || await generalRoom();
    const text = post.kind === 'event' ? `Nouvel événement : ${post.title}` : `Nouvelle annonce : ${post.title}`;
    if (roomId) await hub.push(roomId, SYSTEM_ACTOR_ID, text);
    hub.broadcast('community.published', { id: post.id, kind: post.kind, text, roomId: roomId || null });
  };

  // A request is deliberately not an account: approval still requires a single-use invitation.
  app.post('/api/access-requests', async (req) => {
    limit(`access-request:${req.ip}`, 3, 60 * 60_000);
    const b = parse(z.object({
      nickname: displayText(24, 2),
      contact: z.string().trim().max(100).default(''),
      reason: displayText(500, 10),
    }).strict(), req.body);
    const ipHash = sha(String(req.ip || 'unknown'));
    const duplicate = await db.query(
      `SELECT 1 FROM access_requests WHERE status='pending' AND
       (lower(nickname)=lower($1) OR (ip_hash=$2 AND created_at>now()-interval '24 hours')) LIMIT 1`,
      [b.nickname, ipHash],
    );
    if (duplicate.rowCount) return { ok: true };
    try {
      await db.query('INSERT INTO access_requests(nickname,contact,reason,ip_hash) VALUES($1,$2,$3,$4)',
        [b.nickname, b.contact, b.reason, ipHash]);
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error;
    }
    return { ok: true };
  });

  app.get('/api/admin/access-requests', async (req, reply) => {
    await staff(req, reply, 'manage_members');
    const requests = (await db.query(
      `SELECT id,nickname,contact,reason,status,created_at AS "createdAt"
         FROM access_requests WHERE status='pending' ORDER BY created_at ASC LIMIT 100`,
    )).rows;
    return { requests };
  });

  app.post('/api/admin/access-requests/:id/decision', async (req, reply) => {
    const me = await staff(req, reply, 'manage_members');
    const requestId = id(req);
    const b = parse(z.object({ decision: z.enum(['approve', 'reject']) }).strict(), req.body);
    if (b.decision === 'reject') {
      const result = await db.query(
        `UPDATE access_requests SET status='rejected',reviewed_at=now(),reviewed_by=$2
          WHERE id=$1 AND status='pending' RETURNING id`, [requestId, me.id]);
      if (!result.rowCount) fail(404, 'Demande introuvable ou déjà traitée.');
      await audit(me.id, 'access_request.reject', requestId);
      return { ok: true };
    }
    const invitation = token();
    const created = await tx(db, async (c) => {
      const request = (await c.query(
        `UPDATE access_requests SET status='approved',reviewed_at=now(),reviewed_by=$2
          WHERE id=$1 AND status='pending' RETURNING nickname,id`, [requestId, me.id])).rows[0];
      if (!request) fail(404, 'Demande introuvable ou déjà traitée.');
      await c.query(
        `INSERT INTO invitations(token_hash,label,created_by,target_nickname,target_nickname_key,expires_at)
         VALUES($1,$2,$3,$4,$5,now()+interval '72 hours')`, [sha(invitation), `Admission · ${request.nickname}`, me.id, request.nickname.normalize('NFC').trim(), request.nickname.normalize('NFKC').toLocaleLowerCase('fr')]);
      return request as { id: string; nickname: string };
    });
    await audit(me.id, 'access_request.approve', requestId, { nickname: created.nickname });
    return { ok: true, nickname: created.nickname, path: `/#invite=${invitation}` };
  });

  app.get('/api/members/:id/profile', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const memberId = id(req);
    const member = (await db.query(
      `SELECT u.id,u.nickname,u.status_text AS status,u.bio,u.avatar_color AS color,
              u.avatar_attachment_id AS avatar,m.role,u.created_at AS "joinedAt"
         FROM users u JOIN group_memberships m ON m.user_id=u.id
        WHERE u.id=$1 AND m.status='active'`, [memberId])).rows[0];
    if (!member) fail(404, 'Membre introuvable.');
    const online = hub.online().includes(memberId);
    const hidden = await db.query(`SELECT coalesce((prefs->>'presence')::boolean,true) AS visible FROM users WHERE id=$1`, [memberId]);
    return { ...member, online: online && (hidden.rows[0]?.visible ?? true), isSelf: memberId === me.id };
  });

  app.patch('/api/admin/appearance/global', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const b = parse(z.object({
      attachmentId: uuid.nullable(),
      position: z.enum(['center','top','bottom','left','right','top left','top right','bottom left','bottom right']).default('center'),
      size: z.enum(['cover','contain']).default('cover'),
    }).strict(), req.body);
    if (b.attachmentId) {
      const a = (await db.query(
        `SELECT id FROM attachments WHERE id=$1 AND purpose='background' AND status='ready'`, [b.attachmentId])).rows[0];
      if (!a) fail(400, 'Image de fond indisponible.');
    }
    await db.query(
      `UPDATE app_appearance SET global_background_attachment_id=$1,background_position=$2,background_size=$3,updated_by=$4,updated_at=now() WHERE singleton=true`,
      [b.attachmentId, b.position, b.size, me.id]);
    await audit(me.id, 'appearance.global', b.attachmentId || 'reset');
    hub.broadcast('room.updated', {});
    return { ok: true };
  });

  app.patch('/api/admin/appearance/rooms/:id', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const roomId = id(req);
    const b = parse(z.object({
      attachmentId: uuid.nullable(),
      position: z.enum(['center','top','bottom','left','right','top left','top right','bottom left','bottom right']).default('center'),
      size: z.enum(['cover','contain']).default('cover'),
    }).strict(), req.body);
    const room = (await db.query(`SELECT id FROM rooms WHERE id=$1 AND kind<>'dm'`, [roomId])).rows[0];
    if (!room) fail(404, 'Salon introuvable.');
    if (b.attachmentId) {
      const a = (await db.query(
        `SELECT id FROM attachments WHERE id=$1 AND purpose='background' AND status='ready'`, [b.attachmentId])).rows[0];
      if (!a) fail(400, 'Image de fond indisponible.');
      await db.query(
        `INSERT INTO room_appearance(room_id,background_attachment_id,background_position,background_size,updated_by)
         VALUES($1,$2,$3,$4,$5) ON CONFLICT(room_id) DO UPDATE
         SET background_attachment_id=$2,background_position=$3,background_size=$4,updated_by=$5,updated_at=now()`,
        [roomId, b.attachmentId, b.position, b.size, me.id]);
    } else {
      await db.query('DELETE FROM room_appearance WHERE room_id=$1', [roomId]);
    }
    await audit(me.id, 'appearance.room', roomId, { attachmentId: b.attachmentId });
    hub.broadcast('room.updated', {});
    return { ok: true };
  });

  const postInput = z.object({
    kind: z.enum(['event', 'announcement']),
    title: displayText(100, 3),
    body: displayText(3000, 1),
    roomId: uuid.nullable().optional(),
    imageId: uuid.nullable().optional(),
    startsAt: z.string().datetime().nullable().optional(),
    location: z.string().trim().max(160).default(''),
    publishAt: z.string().datetime().optional(),
  }).strict();

  app.post('/api/community/proposals', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    limit(`event-proposal:${me.id}`, 3, 24 * 60 * 60_000);
    const b = parse(z.object({
      title: displayText(100, 3), body: displayText(3000, 1),
      startsAt: z.string().datetime(), location: z.string().trim().max(160).default(''),
      roomId: uuid.nullable().optional(),
    }).strict(), req.body);
    if (Date.parse(b.startsAt) <= Date.now()) fail(400, 'La date proposée doit être dans le futur.');
    if (b.roomId) {
      const room = (await db.query(`SELECT id FROM rooms WHERE id=$1 AND kind<>'dm' AND enabled=true`, [b.roomId])).rows[0];
      if (!room) fail(400, 'Salon de destination indisponible.');
    }
    const proposal = (await db.query(
      `INSERT INTO community_posts(kind,approval_status,title,body,room_id,starts_at,location,publish_at,created_by)
       VALUES('event','pending',$1,$2,$3,$4,$5,now(),$6) RETURNING id`,
      [b.title, b.body, b.roomId ?? null, b.startsAt, b.location, me.id])).rows[0];
    await audit(me.id, 'community.event.propose', proposal.id);
    hub.broadcast('community.updated', {});
    return { ok: true, id: proposal.id };
  });

  app.get('/api/admin/community/proposals', async (req, reply) => {
    await staff(req, reply, 'manage_rooms');
    return (await db.query(
      `SELECT p.id,p.title,p.body,p.starts_at AS "startsAt",p.location,p.created_at AS "createdAt",
              p.room_id AS "roomId",u.nickname AS author
         FROM community_posts p JOIN users u ON u.id=p.created_by
        WHERE p.kind='event' AND p.approval_status='pending' AND p.cancelled_at IS NULL
        ORDER BY p.created_at ASC LIMIT 100`,
    )).rows;
  });

  app.post('/api/admin/community/proposals/:id/decision', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const proposalId = id(req);
    const b = parse(z.object({ decision: z.enum(['approve', 'reject']) }).strict(), req.body);
    const approved = b.decision === 'approve';
    const updated = await db.query(
      `UPDATE community_posts SET approval_status=$2,
          published_at=CASE WHEN $3::boolean AND publish_at<=now() THEN now() ELSE NULL END,
          updated_at=now()
        WHERE id=$1 AND kind='event' AND approval_status='pending' AND cancelled_at IS NULL
        RETURNING id,kind,title,room_id AS "roomId",published_at AS "publishedAt"`,
      [proposalId, approved ? 'approved' : 'rejected', approved]);
    const proposal = updated.rows[0];
    if (!proposal) fail(404, 'Proposition introuvable ou déjà traitée.');
    await audit(me.id, approved ? 'community.event.approve' : 'community.event.reject', proposalId);
    if (proposal.publishedAt) await announcePublished(proposal);
    hub.broadcast('community.updated', {});
    return { ok: true };
  });

  app.post('/api/admin/community/posts', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const b = parse(postInput, req.body);
    if (b.kind === 'event' && !b.startsAt) fail(400, 'La date de l’événement est obligatoire.');
    if (b.roomId) {
      const room = (await db.query(`SELECT id FROM rooms WHERE id=$1 AND kind<>'dm' AND enabled=true`, [b.roomId])).rows[0];
      if (!room) fail(400, 'Salon de destination indisponible.');
    }
    if (b.imageId) {
      const image = (await db.query(`SELECT id FROM attachments WHERE id=$1 AND status='ready' AND purpose='background'`, [b.imageId])).rows[0];
      if (!image) fail(400, 'Visuel indisponible.');
    }
    const publishAt = b.publishAt || new Date().toISOString();
    if (b.kind === 'event') {
      const startsAt = Date.parse(b.startsAt!);
      if (startsAt <= Date.now()) fail(400, 'La date de l’événement doit être dans le futur.');
      if (Date.parse(publishAt) >= startsAt) fail(400, 'La publication doit précéder le début de l’événement.');
    }
    const created = (await db.query(
      `INSERT INTO community_posts(kind,title,body,room_id,image_attachment_id,starts_at,location,publish_at,published_at,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $8::timestamptz<=now() THEN now() END,$9)
       RETURNING id,kind,title,body,room_id AS "roomId",starts_at AS "startsAt",location,publish_at AS "publishAt",published_at AS "publishedAt"`,
      [b.kind, b.title, b.body, b.roomId ?? null, b.imageId ?? null, b.startsAt ?? null, b.location, publishAt, me.id])).rows[0];
    await audit(me.id, `community.${b.kind}.create`, created.id);
    if (created.publishedAt) { await announcePublished({ id: created.id, kind: created.kind, title: created.title, roomId: created.roomId }); hub.broadcast('community.updated', {}); }
    return created;
  });

  app.get('/api/admin/community/scheduled', async (req, reply) => {
    await staff(req, reply, 'manage_rooms');
    return (await db.query(
      `SELECT p.id,p.kind,p.title,p.body,p.publish_at AS "publishAt",p.starts_at AS "startsAt",
              p.location,p.room_id AS "roomId",u.nickname AS author
         FROM community_posts p LEFT JOIN users u ON u.id=p.created_by
        WHERE p.published_at IS NULL AND p.approval_status='approved' AND p.cancelled_at IS NULL
        ORDER BY p.publish_at ASC LIMIT 100`,
    )).rows;
  });

  app.post('/api/admin/community/posts/:id/pin', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const postId = id(req);
    const changed = (await db.query(
      `UPDATE community_posts SET pinned_at=CASE WHEN pinned_at IS NULL THEN now() ELSE NULL END,updated_at=now()
        WHERE id=$1 AND kind='announcement' AND published_at IS NOT NULL AND cancelled_at IS NULL
        RETURNING id,pinned_at AS "pinnedAt"`, [postId])).rows[0];
    if (!changed) fail(404, 'Annonce introuvable.');
    await audit(me.id, changed.pinnedAt ? 'community.announcement.pin' : 'community.announcement.unpin', postId);
    hub.broadcast('community.updated', {});
    return changed;
  });
  app.patch('/api/admin/community/posts/:id', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const postId = id(req);
    const b = parse(z.object({
      title: displayText(100, 3).optional(),
      body: displayText(3000, 1).optional(),
      startsAt: z.string().datetime().nullable().optional(),
      location: z.string().trim().max(160).optional(),
      publishAt: z.string().datetime().optional(),
      roomId: uuid.nullable().optional(),
    }).strict(), req.body);
    if (b.roomId) {
      const room = (await db.query(`SELECT id FROM rooms WHERE id=$1 AND kind<>'dm' AND enabled=true`, [b.roomId])).rows[0];
      if (!room) fail(400, 'Salon de destination indisponible.');
    }
    if (b.startsAt !== undefined || b.publishAt !== undefined) {
      const current = (await db.query(
        'SELECT kind,starts_at AS "startsAt",publish_at AS "publishAt" FROM community_posts WHERE id=$1 AND cancelled_at IS NULL',
        [postId],
      )).rows[0];
      if (!current) fail(404, 'Publication introuvable.');
      const startsAt = b.startsAt === undefined ? current.startsAt : b.startsAt;
      const publishAt = b.publishAt === undefined ? current.publishAt : b.publishAt;
      if (current.kind === 'event' && b.startsAt !== undefined && startsAt && new Date(startsAt).getTime() <= Date.now()) {
        fail(400, 'La nouvelle date de l’événement doit être dans le futur.');
      }
      if (current.kind === 'event' && startsAt && publishAt && new Date(publishAt).getTime() >= new Date(startsAt).getTime()) {
        fail(400, 'La publication doit précéder le début de l’événement.');
      }
    }
    const changed = (await db.query(
      `UPDATE community_posts SET
         title=coalesce($2,title),body=coalesce($3,body),starts_at=coalesce($4,starts_at),
         location=coalesce($5,location),publish_at=coalesce($6,publish_at),
         room_id=CASE WHEN $7::boolean THEN $8::uuid ELSE room_id END,updated_at=now()
       WHERE id=$1 AND cancelled_at IS NULL RETURNING id,kind`,
      [postId, b.title ?? null, b.body ?? null, b.startsAt ?? null, b.location ?? null, b.publishAt ?? null,
        b.roomId !== undefined, b.roomId ?? null])).rows[0];
    if (!changed) fail(404, 'Publication introuvable.');
    await audit(me.id, 'community.post.update', postId, b);
    hub.broadcast('community.updated', {});
    return { ok: true };
  });

  app.delete('/api/admin/community/posts/:id', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const postId = id(req);
    const changed = await db.query(
      `UPDATE community_posts SET cancelled_at=now(),updated_at=now() WHERE id=$1 AND cancelled_at IS NULL`, [postId]);
    if (!changed.rowCount) fail(404, 'Publication introuvable.');
    await audit(me.id, 'community.post.cancel', postId);
    hub.broadcast('community.updated', {});
    return { ok: true };
  });

  app.get('/api/community', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    // Rattrape une publication dont l'heure est passée pendant la mise en veille du service.
    await publishDue();
    await sendEventReminders();
    const posts = (await db.query(
      `SELECT p.id,p.kind,p.title,p.body,p.room_id AS "roomId",p.image_attachment_id AS "imageId",
              p.starts_at AS "startsAt",p.location,p.pinned_at AS "pinnedAt",p.publish_at AS "publishAt",p.published_at AS "publishedAt",
              p.created_at AS "createdAt",u.nickname AS author,
              (SELECT count(*)::int FROM event_rsvps r WHERE r.post_id=p.id AND r.status='going') AS going,
              (SELECT count(*)::int FROM event_rsvps r WHERE r.post_id=p.id AND r.status='interested') AS interested,
              (SELECT status FROM event_rsvps r WHERE r.post_id=p.id AND r.user_id=$1) AS "myRsvp"
         FROM community_posts p LEFT JOIN users u ON u.id=p.created_by
        WHERE p.published_at IS NOT NULL AND p.approval_status='approved' AND p.cancelled_at IS NULL
        ORDER BY (p.pinned_at IS NOT NULL) DESC, CASE WHEN p.kind='event' THEN 0 ELSE 1 END, p.starts_at ASC NULLS LAST, p.published_at DESC
        LIMIT 100`, [me.id])).rows;
    const news = (await db.query(
      `SELECT n.id,n.title,n.summary,n.url,n.category,n.published_at AS "publishedAt",
              s.name AS source,s.id AS "sourceId"
         FROM news_items n JOIN news_sources s ON s.id=n.source_id
        WHERE s.enabled=true ORDER BY n.published_at DESC NULLS LAST,n.fetched_at DESC LIMIT 100`,
    )).rows;
    const sources = (await db.query(
      `SELECT id,name,category,enabled,last_synced_at AS "lastSyncedAt"
         FROM news_sources ORDER BY category,name`,
    )).rows;
    return { posts, news, sources };
  });

  app.put('/api/community/posts/:id/rsvp', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const postId = id(req);
    const b = parse(z.object({ status: z.enum(['going', 'interested']).nullable() }).strict(), req.body);
    const post = (await db.query(
      `SELECT id FROM community_posts WHERE id=$1 AND kind='event' AND published_at IS NOT NULL AND cancelled_at IS NULL`, [postId])).rows[0];
    if (!post) fail(404, 'Événement introuvable.');
    if (b.status) {
      await db.query(
        `INSERT INTO event_rsvps(post_id,user_id,status) VALUES($1,$2,$3)
         ON CONFLICT(post_id,user_id) DO UPDATE SET status=$3,updated_at=now()`, [postId, me.id, b.status]);
    } else {
      await db.query('DELETE FROM event_rsvps WHERE post_id=$1 AND user_id=$2', [postId, me.id]);
    }
    hub.broadcast('community.updated', {});
    return { ok: true };
  });

  app.get('/api/admin/news-sources', async (req, reply) => {
    await staff(req, reply, 'manage_rooms');
    return (await db.query(
      `SELECT id,name,category,enabled,last_synced_at AS "lastSyncedAt",last_error_at AS "lastErrorAt"
         FROM news_sources ORDER BY category,name`,
    )).rows;
  });

  app.patch('/api/admin/news-sources/:id', async (req, reply) => {
    const me = await staff(req, reply, 'manage_rooms');
    const sourceId = parse(z.string().min(1).max(40), (req.params as any).id);
    const b = parse(z.object({ enabled: z.boolean() }).strict(), req.body);
    const updated = await db.query('UPDATE news_sources SET enabled=$2 WHERE id=$1', [sourceId, b.enabled]);
    if (!updated.rowCount) fail(404, 'Source introuvable.');
    await audit(me.id, 'news.source.update', sourceId, b);
    return { ok: true };
  });

  async function refreshNews() {
    const sources = (await db.query('SELECT id,feed_url,allowed_host,category FROM news_sources WHERE enabled=true')).rows;
    await Promise.all(sources.map(async (source) => {
      try {
        const response = await fetch(source.feed_url, {
          headers: { 'user-agent': 'CRAZY-GANG-NewsReader/1.0 (+RSS; contact administrator)', accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
          signal: AbortSignal.timeout(7000),
          redirect: 'error',
        });
        if (!response.ok) throw new Error(`RSS HTTP ${response.status}`);
        const xml = await response.text();
        if (xml.length > 1_500_000) throw new Error('RSS trop volumineux.');
        const blocks = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].slice(0, 30).map((m) => m[0]);
        for (const block of blocks) {
          const title = xmlField(block, 'title').slice(0, 240);
          const rawUrl = xmlLink(block);
          const rawSummary = xmlField(block, 'description') || xmlField(block, 'summary') || xmlField(block, 'content');
          const date = Date.parse(xmlField(block, 'pubDate') || xmlField(block, 'published') || xmlField(block, 'updated') || '');
          if (!title || !rawUrl) continue;
          let link: URL;
          try { link = new URL(rawUrl); } catch { continue; }
          if (link.protocol !== 'https:' || !(link.hostname === source.allowed_host || link.hostname.endsWith('.' + source.allowed_host))) continue;
          const summary = rawSummary.slice(0, 180);
          await db.query(
            `INSERT INTO news_items(source_id,url,title,summary,category,published_at)
             VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(url) DO UPDATE
             SET title=EXCLUDED.title,summary=EXCLUDED.summary,category=EXCLUDED.category,
                 published_at=coalesce(EXCLUDED.published_at,news_items.published_at),fetched_at=now()`,
            [source.id, link.toString(), title, summary, source.category, Number.isFinite(date) ? new Date(date).toISOString() : null],
          );
        }
        await db.query('UPDATE news_sources SET last_synced_at=now(),last_error_at=NULL WHERE id=$1', [source.id]);
      } catch {
        await db.query('UPDATE news_sources SET last_error_at=now() WHERE id=$1', [source.id]).catch(() => {});
      }
    }));
    await db.query(`DELETE FROM news_items WHERE fetched_at<now()-interval '45 days'`).catch(() => {});
    hub.broadcast('community.updated', {});
  }

  let refreshTimer: ReturnType<typeof setInterval> | undefined;
  let publishTimer: ReturnType<typeof setInterval> | undefined;
  let reminderTimer: ReturnType<typeof setInterval> | undefined;
  async function publishDue() {
    const due = await db.query(
      `UPDATE community_posts SET published_at=now(),updated_at=now()
        WHERE published_at IS NULL AND approval_status='approved' AND publish_at<=now() AND cancelled_at IS NULL
        RETURNING id,kind,title,room_id AS "roomId"`,
    );
    if (due.rowCount) {
      await Promise.allSettled(due.rows.map((post) => announcePublished(post)));
      hub.broadcast('community.updated', { posts: due.rows });
    }
  }
  async function sendEventReminders() {
    const due = await db.query(
      `UPDATE community_posts SET reminder_sent_at=now(),updated_at=now()
        WHERE kind='event' AND published_at IS NOT NULL AND approval_status='approved'
          AND cancelled_at IS NULL AND reminder_sent_at IS NULL
          AND starts_at>now() AND starts_at<=now()+interval '30 minutes'
        RETURNING id,title,starts_at AS "startsAt",room_id AS "roomId"`,
    );
    for (const event of due.rows) {
      const text = `Rappel : « ${event.title} » commence dans moins de 30 minutes.`;
      const roomId = event.roomId || await generalRoom();
      if (roomId) await hub.push(roomId, SYSTEM_ACTOR_ID, text);
      hub.broadcast('community.reminder', { id: event.id, text, startsAt: event.startsAt, roomId: roomId || null });
    }
  }
  if (process.env.NODE_ENV !== 'test') {
    const initial = setTimeout(() => {
      void refreshNews().catch(() => {});
      void publishDue().catch(() => {});
      void sendEventReminders().catch(() => {});
    }, 4000);
    initial.unref?.();
    refreshTimer = setInterval(() => { void refreshNews().catch(() => {}); }, 15 * 60_000);
    publishTimer = setInterval(() => { void publishDue().catch(() => {}); }, 15_000);
    reminderTimer = setInterval(() => { void sendEventReminders().catch(() => {}); }, 60_000);
    refreshTimer.unref?.();
    publishTimer.unref?.();
    reminderTimer.unref?.();
  }
  app.addHook('onClose', async () => {
    if (refreshTimer) clearInterval(refreshTimer);
    if (publishTimer) clearInterval(publishTimer);
    if (reminderTimer) clearInterval(reminderTimer);
  });
}
