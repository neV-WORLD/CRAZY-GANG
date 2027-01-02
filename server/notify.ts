import type pg from 'pg';
import type { Hub } from './hub.js';

type Q = pg.Pool | pg.PoolClient;

/** Reconnaît le surnom complet après @, y compris les symboles et espaces Unicode. */
function containsMention(body: string, nickname: string) {
  const source = body.normalize('NFKC').toLocaleLowerCase('fr');
  const token = '@' + nickname.normalize('NFKC').toLocaleLowerCase('fr');
  if (!nickname.trim()) return false;
  let from = 0;
  while (true) {
    const at = source.indexOf(token, from);
    if (at < 0) return false;
    const before = at ? source[at - 1] : '';
    const after = source[at + token.length] || '';
    const boundary = (c: string) => !c || !/[\\p{L}\\p{N}_]/u.test(c);
    if (boundary(before) && boundary(after)) return true;
    from = at + token.length;
  }
}

/** Accusés et activités d'un nouveau message. Appelé dans la transaction d'envoi. */
export async function recordMessage(c: Q, o: { messageId: string; roomId: string; kind: string; senderId: string; body: string; replyTo?: string }) {
  await c.query(
    `INSERT INTO message_receipts(message_id,user_id)
       SELECT $1, m.user_id FROM group_memberships m
        WHERE m.status='active' AND m.user_id<>$3
          AND ($4<>'dm' OR EXISTS(SELECT 1 FROM room_members r WHERE r.room_id=$2 AND r.user_id=m.user_id))`,
    [o.messageId, o.roomId, o.senderId, o.kind]);
  const { rows: candidates } = await c.query(
    'SELECT r.user_id, u.nickname FROM message_receipts r JOIN users u ON u.id=r.user_id WHERE r.message_id=$1',
    [o.messageId]);
  const mentioned = candidates.filter((r) => containsMention(o.body, r.nickname)).map((r) => r.user_id);
  // Une seule activité par destinataire et par message : mention, sinon réponse, sinon message privé.
  const { rows } = await c.query(
    `INSERT INTO notifications(user_id,actor_id,kind,room_id,message_id)
       SELECT x.user_id, $3, x.kind, $2, $1 FROM (
         SELECT r.user_id, CASE
             WHEN r.user_id = ANY($4::uuid[]) THEN 'mention'
             WHEN r.user_id = (SELECT user_id FROM messages WHERE id=$5) THEN 'reply'
             WHEN $6='dm' THEN 'dm' END AS kind
           FROM message_receipts r JOIN users u ON u.id=r.user_id
          WHERE r.message_id=$1
            AND NOT EXISTS(SELECT 1 FROM blocked_users b WHERE b.user_id=r.user_id AND b.blocked_id=$3)
            AND (
              coalesce((SELECT level FROM room_prefs p WHERE p.room_id=$2 AND p.user_id=r.user_id),'all') <> 'none'
              OR ($6 <> 'dm' AND coalesce((u.prefs->>'priorityGroupNotifications')::boolean,false))
            )
       ) x WHERE x.kind IS NOT NULL
     ON CONFLICT DO NOTHING RETURNING user_id, kind`,
    [o.messageId, o.roomId, o.senderId, mentioned, o.replyTo ?? null, o.kind]);
  return rows as { user_id: string; kind: string }[];
}

/** Compteurs d'accusés pour les messages de leur auteur. */
export async function receiptStats(db: Q, ids: string[]) {
  if (!ids.length) return [];
  const { rows } = await db.query(
    `SELECT message_id AS id, count(*)::int AS total, count(delivered_at)::int AS delivered, count(read_at)::int AS read
       FROM message_receipts WHERE message_id = ANY($1) GROUP BY message_id`, [ids]);
  return rows as { id: string; total: number; delivered: number; read: number }[];
}

async function report(db: pg.Pool, hub: Hub, rows: { author: string; room_id: string; id: string }[]) {
  const groups = new Map<string, { author: string; roomId: string; ids: string[] }>();
  for (const r of rows) {
    const k = r.author + r.room_id;
    const g = groups.get(k) || { author: r.author, roomId: r.room_id, ids: [] };
    g.ids.push(r.id); groups.set(k, g);
  }
  for (const g of groups.values()) hub.toUser(g.author, 'message.receipts', { roomId: g.roomId, items: await receiptStats(db, g.ids) });
}

/** « Reçu » : le contenu est parvenu à un appareil du destinataire. */
export async function markDelivered(db: pg.Pool, hub: Hub, userId: string, roomId?: string) {
  const { rows } = await db.query(
    `UPDATE message_receipts r SET delivered_at=now() FROM messages m
      WHERE r.message_id=m.id AND r.user_id=$1 AND r.delivered_at IS NULL AND ($2::uuid IS NULL OR m.room_id=$2)
      RETURNING m.user_id AS author, m.room_id, m.id`, [userId, roomId ?? null]);
  await report(db, hub, rows);
}

/** « Lu » : la conversation était réellement affichée. Sans partage, aucune heure de lecture n'est enregistrée. */
export async function markRead(db: pg.Pool, hub: Hub, userId: string, roomId: string, seq: number) {
  const { rows } = await db.query(
    `UPDATE message_receipts r SET delivered_at=coalesce(r.delivered_at,now()),
        read_at=CASE WHEN coalesce((SELECT (prefs->>'readReceipts')::boolean FROM users WHERE id=$1),true) THEN now() END
       FROM messages m
      WHERE r.message_id=m.id AND r.user_id=$1 AND r.read_at IS NULL AND m.room_id=$2 AND m.seq<=$3
      RETURNING m.user_id AS author, m.room_id, m.id`, [userId, roomId, seq]);
  const n = await db.query(
    `UPDATE notifications n SET read_at=now() FROM messages m
      WHERE n.message_id=m.id AND n.user_id=$1 AND n.room_id=$2 AND n.read_at IS NULL AND m.seq<=$3`, [userId, roomId, seq]);
  if (n.rowCount) hub.toUser(userId, 'notification.changed', {});
  await report(db, hub, rows);
}
