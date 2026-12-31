import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { fail } from './http.js';
import { PERMISSIONS, defaultAllowed, type Permission } from './shared.js';

// Argon2id (algorithm 2), paramètres OWASP.
export const hashSecret = (s: string) => hash(s, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });
export const verifySecret = (h: string, s: string) => verify(h, s);
export const token = () => randomBytes(32).toString('base64url');
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const nickKey = (n: string) => n.normalize('NFKC').toLocaleLowerCase('fr');

const SESSION_DAYS = 30;
export const cookieName = (prod: boolean) => (prod ? '__Host-cg' : 'cg');
const cookieOpts = (prod: boolean) => ({ path: '/', httpOnly: true, secure: prod, sameSite: 'strict' as const, maxAge: SESSION_DAYS * 86400 });

export type Me = {
  id: string; nickname: string; role: 'owner' | 'admin' | 'member'; sessionId: string; csrf: string;
  permissions: Record<Permission, boolean>;
};

export async function startSession(db: pg.Pool | pg.PoolClient, req: FastifyRequest, reply: FastifyReply, userId: string, prod: boolean) {
  const t = token();
  const old = req.cookies[cookieName(prod)];
  if (old) await db.query('DELETE FROM sessions WHERE token_hash=$1', [sha(old)]);
  await db.query(
    `INSERT INTO sessions(token_hash,user_id,csrf,user_agent,expires_at) VALUES($1,$2,$3,$4,now()+interval '${SESSION_DAYS} days')`,
    [sha(t), userId, token(), String(req.headers['user-agent'] || '').slice(0, 200)],
  );
  reply.setCookie(cookieName(prod), t, cookieOpts(prod));
}

export async function permissionsFor(db: pg.Pool, userId: string, role: string) {
  const { rows } = await db.query('SELECT permission, allowed FROM member_permissions WHERE user_id=$1', [userId]);
  const own = new Map<string, boolean>(rows.map((r) => [r.permission, r.allowed]));
  return Object.fromEntries((Object.keys(PERMISSIONS) as Permission[]).map((p) => [
    p, role === 'owner' ? true : own.get(p) ?? defaultAllowed(role, p),
  ])) as Record<Permission, boolean>;
}

/** Résout la session ; fait tourner le jeton toutes les 24 h lorsqu'une réponse HTTP est disponible. */
export async function loadSession(db: pg.Pool, raw: string | undefined, prod: boolean, reply?: FastifyReply): Promise<Me | null> {
  if (!raw) return null;
  const { rows } = await db.query(
    `SELECT s.id session_id, s.csrf, s.rotated_at, u.id, u.nickname, m.role
       FROM sessions s JOIN users u ON u.id=s.user_id JOIN group_memberships m ON m.user_id=u.id
      WHERE s.token_hash=$1 AND s.expires_at>now() AND m.status='active'`, [sha(raw)]);
  const r = rows[0];
  if (!r) return null;
  if (reply && Date.now() - new Date(r.rotated_at).getTime() > 86_400_000) {
    const next = token();
    const u = await db.query('UPDATE sessions SET token_hash=$1, rotated_at=now(), last_seen_at=now() WHERE id=$2 AND token_hash=$3', [sha(next), r.session_id, sha(raw)]);
    if (u.rowCount) reply.setCookie(cookieName(prod), next, cookieOpts(prod));
  }
  return { id: r.id, nickname: r.nickname, role: r.role, sessionId: r.session_id, csrf: r.csrf, permissions: await permissionsFor(db, r.id, r.role) };
}

export function need(me: Me, p: Permission) {
  if (!me.permissions[p]) fail(403, `Permission refusée : « ${PERMISSIONS[p]} » est désactivé pour toi.`);
}
