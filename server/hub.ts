import type { FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import type pg from 'pg';
import * as webpush from 'web-push';
import type { Config } from './config.js';
import { cookieName, loadSession, sha } from './auth.js';

type Client = { ws: WebSocket; userId: string; sessionId: string; tokenHash: string; visible: boolean; alive: boolean; typingAt: number };

export function createHub(db: pg.Pool, config: Config) {
  const clients = new Set<Client>();
  const errors: { at: string; what: string }[] = [];
  if (config.vapid) webpush.setVapidDetails(config.vapid.subject, config.vapid.publicKey, config.vapid.privateKey);

  const send = (c: Client, type: string, data: unknown) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify({ type, data })); };
  const online = () => [...new Set([...clients].filter((c) => c.visible).map((c) => c.userId))];
  const broadcast = (type: string, data: unknown) => clients.forEach((c) => send(c, type, data));
  const presence = () => broadcast('member.presence', { online: online() });

  /** null = tout le monde ; sinon les membres de la conversation privée. */
  async function audience(roomId: string): Promise<Set<string> | null> {
    const { rows } = await db.query('SELECT kind FROM rooms WHERE id=$1', [roomId]);
    if (rows[0] && rows[0].kind !== 'dm') return null;
    const m = await db.query('SELECT user_id FROM room_members WHERE room_id=$1', [roomId]);
    return new Set(m.rows.map((r) => r.user_id));
  }
  async function toRoom(roomId: string, type: string, data: unknown, except?: string) {
    const who = await audience(roomId);
    clients.forEach((c) => { if (c.userId !== except && (!who || who.has(c.userId))) send(c, type, data); });
  }
  function drop(match: (c: Client) => boolean) {
    for (const c of clients) if (match(c)) { send(c, 'member.session_revoked', {}); c.ws.close(4001, 'revoked'); clients.delete(c); }
    presence();
  }

  const hooks = { delivered: async (_userId: string, _roomId: string) => {} };

  return {
    hooks, errors, toRoom, broadcast, online, presence,
    noteError(what: string) { errors.unshift({ at: new Date().toISOString(), what }); errors.length = Math.min(errors.length, 30); },
    dropUser: (userId: string) => drop((c) => c.userId === userId),
    dropSession: (sessionId: string) => drop((c) => c.sessionId === sessionId),
    toUser(userId: string, type: string, data: unknown) { clients.forEach((c) => c.userId === userId && send(c, type, data)); },

    async connect(ws: WebSocket, req: FastifyRequest) {
      const origin = req.headers.origin;
      const expected = config.appOrigin || `${req.protocol}://${req.headers.host}`;
      const raw = req.cookies[cookieName(config.prod)];
      // Un navigateur envoie toujours Origin ; il doit correspondre (anti détournement inter-sites).
      if (!origin || origin.replace(/^ws/, 'http') !== expected) return ws.close(4003, 'origin');
      const me = await loadSession(db, raw, config.prod).catch(() => null);
      if (!me) return ws.close(4001, 'auth');
      if ([...clients].filter((c) => c.userId === me.id).length >= 8) return ws.close(4008, 'trop de connexions');
      const u = await db.query('SELECT prefs FROM users WHERE id=$1', [me.id]);
      const client: Client = { ws, userId: me.id, sessionId: me.sessionId, tokenHash: sha(raw!), visible: u.rows[0]?.prefs.presence !== false, alive: true, typingAt: 0 };
      clients.add(client);
      ws.on('pong', () => (client.alive = true));
      ws.on('close', () => { clients.delete(client); presence(); });
      ws.on('error', () => {});
      ws.on('message', async (buf) => {
        try {
          const msg = JSON.parse(buf.toString());
          if (msg.type === 'delivered') {
            const who = await audience(String(msg.roomId));
            if (!who || who.has(client.userId)) await hooks.delivered(client.userId, String(msg.roomId));
            return;
          }
          if (msg.type !== 'typing' || Date.now() - client.typingAt < 1500) return;
          client.typingAt = Date.now();
          const who = await audience(String(msg.roomId));
          if (who && !who.has(client.userId)) return;
          await toRoom(String(msg.roomId), 'member.typing', { roomId: msg.roomId, userId: client.userId }, client.userId);
        } catch { /* message ignoré */ }
      });
      send(client, 'hello', { online: online() });
      presence();
    },
    setVisible(userId: string, visible: boolean) { clients.forEach((c) => c.userId === userId && (c.visible = visible)); presence(); },

    /** Ferme les connexions dont la session a expiré ou a été supprimée ; entretient les sockets. */
    async sweep() {
      if (!clients.size) return;
      const ids = [...clients].map((c) => c.sessionId);
      const { rows } = await db.query(
        `SELECT s.id FROM sessions s JOIN group_memberships m ON m.user_id=s.user_id
          WHERE s.id = ANY($1) AND s.expires_at>now() AND m.status='active'`, [ids]);
      const valid = new Set(rows.map((r) => r.id));
      drop((c) => !valid.has(c.sessionId));
      clients.forEach((c) => { if (!c.alive) return c.ws.terminate(); c.alive = false; c.ws.ping(); });
    },
    close() { clients.forEach((c) => c.ws.terminate()); clients.clear(); },

    async push(roomId: string, senderId: string, title: string, mentioned: string[] = []) {
      if (!config.vapid) return;
      const who = await audience(roomId);
      const { rows } = await db.query(
        `SELECT p.endpoint,p.data,p.user_id,u.prefs FROM push_subscriptions p
           JOIN users u ON u.id=p.user_id JOIN sessions s ON s.id=p.session_id AND s.expires_at>now()
           JOIN group_memberships m ON m.user_id=p.user_id AND m.status='active'
          WHERE p.user_id<>$1 AND NOT EXISTS(SELECT 1 FROM blocked_users b WHERE b.user_id=p.user_id AND b.blocked_id=$1)`, [senderId]);
      const connected = new Set([...clients].map((c) => c.userId));
      const levels = new Map((await db.query('SELECT user_id, level FROM room_prefs WHERE room_id=$1', [roomId])).rows.map((r) => [r.user_id, r.level]));
      const priority = (r: { user_id: string; prefs: Record<string, unknown> }) => who === null && r.prefs.priorityGroupNotifications === true;
      const wants = (r: { user_id: string; prefs: Record<string, unknown> }) => priority(r)
        || (levels.get(r.user_id) !== 'none' && (levels.get(r.user_id) !== 'mentions' || mentioned.includes(r.user_id)));
      await Promise.allSettled(rows.filter((r) => (!who || who.has(r.user_id)) && !connected.has(r.user_id) && r.prefs.push !== false && r.prefs.notify !== false
        && (r.prefs.dnd !== true || priority(r)) && wants(r))
        .map((r) => webpush.sendNotification(r.data, JSON.stringify({ title: 'CRAZY GANG', body: r.prefs.hidePreview ? 'Nouveau message' : title, roomId }), { TTL: 3600 })
          .catch(async (e) => { if (e.statusCode === 404 || e.statusCode === 410) await db.query('DELETE FROM push_subscriptions WHERE endpoint=$1', [r.endpoint]); })));
    },
  };
}

export type Hub = ReturnType<typeof createHub>;
