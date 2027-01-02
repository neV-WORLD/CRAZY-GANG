import { createHmac, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { need, type Me } from '../auth.js';
import { fail } from '../http.js';

const b64 = (value: string) => Buffer.from(value).toString('base64url');

function accessToken(ctx: Ctx, me: Me, roomName: string) {
  const { livekitApiKey, livekitApiSecret } = ctx.config;
  if (!livekitApiKey || !livekitApiSecret || !ctx.config.livekitUrl) {
    fail(503, 'Les appels ne sont pas encore configurés sur le serveur.');
  }

  const now = Math.floor(Date.now() / 1000);
  const identity = `cg-${me.id}-${randomUUID()}`;
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64(JSON.stringify({
    iss: livekitApiKey,
    sub: identity,
    name: me.nickname,
    nbf: now - 5,
    exp: now + 600,
    video: {
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canPublishSources: ['microphone', 'camera'],
      canSubscribe: true,
      canPublishData: false,
    },
  }));
  const unsigned = `${header}.${payload}`;
  const signature = createHmac('sha256', livekitApiSecret).update(unsigned).digest('base64url');
  return { serverUrl: ctx.config.livekitUrl, token: `${unsigned}.${signature}` };
}

async function accessibleRoom(ctx: Ctx, me: Me, roomId: string) {
  const { rows } = await ctx.db.query(
    `SELECT r.id,r.kind,r.enabled,
       EXISTS(SELECT 1 FROM room_members m WHERE m.room_id=r.id AND m.user_id=$2) AS joined
     FROM rooms r WHERE r.id=$1`, [roomId, me.id]);
  const room = rows[0];
  if (!room || (room.kind === 'dm' ? !room.joined : !room.enabled)) fail(404, 'Conversation introuvable.');
  if (room.kind === 'dm') need(me, 'dm');
  return room;
}

export function callRoutes(app: FastifyInstance, ctx: Ctx) {
  app.post('/api/rooms/:id/calls', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const roomId = z.string().uuid().parse((req.params as { id?: unknown }).id);
    const room = await accessibleRoom(ctx, me, roomId);
    ctx.limit(`call:${me.id}`, 8, 60_000);
    const body = z.object({ kind: z.enum(['audio', 'video']) }).parse(req.body ?? {});

    const existing = await ctx.db.query(
      `SELECT id FROM calls WHERE room_id=$1 AND status IN ('ringing','active') AND expires_at>now() LIMIT 1`,
      [roomId]);
    if (existing.rowCount) fail(409, 'Un appel est déjà en cours dans cette conversation.');

    const callRoomName = `crazy-gang-${randomUUID().replaceAll('-', '')}`;
    const media = accessToken(ctx, me, callRoomName);
    const created = await ctx.db.query(
      `INSERT INTO calls(room_id,call_room_name,kind,created_by,status,expires_at)
       VALUES($1,$2,$3,$4,'active',now()+interval '2 hours')
       RETURNING id,created_at`, [roomId, callRoomName, body.kind, me.id]);
    const callId = created.rows[0].id as string;

    await ctx.hub.toRoom(roomId, 'call.incoming', {
      callId, roomId, kind: body.kind, callerId: me.id, callerName: me.nickname,
      createdAt: created.rows[0].created_at,
    }, me.id);

    return { callId, roomId, kind: body.kind, ...media, initiator: true };
  });

  app.post('/api/calls/:id/token', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const callId = z.string().uuid().parse((req.params as { id?: unknown }).id);
    const { rows } = await ctx.db.query(
      `SELECT c.id,c.room_id,c.call_room_name,c.kind,c.created_by,c.status,c.expires_at,r.kind AS room_kind
       FROM calls c JOIN rooms r ON r.id=c.room_id WHERE c.id=$1`, [callId]);
    const call = rows[0];
    if (!call || !['ringing', 'active'].includes(call.status) || new Date(call.expires_at).getTime() <= Date.now()) {
      fail(404, 'Cet appel n’est plus disponible.');
    }
    await accessibleRoom(ctx, me, call.room_id);
    ctx.limit(`call-token:${me.id}`, 12, 60_000);
    const media = accessToken(ctx, me, call.call_room_name);
    await ctx.db.query('UPDATE calls SET last_activity_at=now() WHERE id=$1', [callId]);
    await ctx.hub.toRoom(call.room_id, 'call.participant_joining', {
      callId, userId: me.id, nickname: me.nickname,
    }, me.id);
    return { callId, roomId: call.room_id, kind: call.kind, ...media, initiator: call.created_by === me.id };
  });

  app.post('/api/calls/:id/decline', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const callId = z.string().uuid().parse((req.params as { id?: unknown }).id);
    const { rows } = await ctx.db.query(
      `SELECT c.id,c.room_id,r.kind AS room_kind FROM calls c
       JOIN rooms r ON r.id=c.room_id
       WHERE c.id=$1 AND c.status IN ('ringing','active') AND c.expires_at>now()`, [callId]);
    const call = rows[0];
    if (!call) return { ok: true };
    await accessibleRoom(ctx, me, call.room_id);
    if (call.room_kind === 'dm') {
      await ctx.db.query(`UPDATE calls SET status='ended',ended_at=now() WHERE id=$1`, [callId]);
      await ctx.hub.toRoom(call.room_id, 'call.ended', { callId, roomId: call.room_id, endedBy: me.id });
    } else {
      await ctx.hub.toRoom(call.room_id, 'call.declined', {
        callId, roomId: call.room_id, userId: me.id, nickname: me.nickname,
      }, me.id);
    }
    return { ok: true };
  });

  app.post('/api/calls/:id/end', async (req, reply) => {
    const me = await ctx.auth(req, reply);
    const callId = z.string().uuid().parse((req.params as { id?: unknown }).id);
    const { rows } = await ctx.db.query(
      `SELECT c.id,c.room_id,c.created_by,r.kind AS room_kind
       FROM calls c JOIN rooms r ON r.id=c.room_id
       WHERE c.id=$1 AND c.status IN ('ringing','active') AND c.expires_at>now()`, [callId]);
    const call = rows[0];
    if (!call) return { ok: true };
    await accessibleRoom(ctx, me, call.room_id);
    if (call.created_by !== me.id && call.room_kind !== 'dm' && !['owner', 'admin'].includes(me.role)) {
      fail(403, 'Seul l’initiateur ou un administrateur peut terminer cet appel de groupe.');
    }
    await ctx.db.query(`UPDATE calls SET status='ended',ended_at=now() WHERE id=$1`, [callId]);
    await ctx.hub.toRoom(call.room_id, 'call.ended', { callId, roomId: call.room_id, endedBy: me.id });
    return { ok: true };
  });
}
