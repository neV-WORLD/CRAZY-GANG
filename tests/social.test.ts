import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import WebSocket from 'ws';
import { start, SETUP, db_url } from './helpers.js';
import { createPool, migrate } from '../server/db.js';
import { loadConfig } from '../server/config.js';

let s: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { s = await start(); });
afterAll(async () => { await s.stop(); });

class User {
  cookie = ''; csrf = ''; id = '';
  async req(path: string, method = 'GET', body?: unknown) {
    const r = await fetch(s.url + path, {
      method, headers: { cookie: this.cookie, origin: s.url, ...(body ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' ? { 'x-csrf-token': this.csrf } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = r.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
  }
  async hello() { const r = await this.req('/api/me'); this.csrf = r.body.csrf; this.id = r.body.id; }
}
const owner = new User(), alice = new User(), bob = new User();
let general = '', dm = '';
const say = (u: User, room: string, body: string, extra: object = {}) => u.req(`/api/rooms/${room}/messages`, 'POST', { clientId: crypto.randomUUID(), body, ...extra });
const info = async (u: User, id: string) => u.req(`/api/messages/${id}/info`);
const feed = async (u: User, id: string) => (await u.req('/api/notifications')).body as { unread: number; items: any[] };

function socket(u: User) {
  const events: any[] = [];
  const ws = new WebSocket(s.url.replace('http', 'ws') + '/ws', { headers: { cookie: u.cookie, origin: s.url } });
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  const wait = async (type: string, ok: (d: any) => boolean = () => true) => {
    for (let i = 0; i < 150; i++) { const e = events.find((x) => x.type === type && ok(x.data)); if (e) return e.data; await new Promise((r) => setTimeout(r, 20)); }
    throw new Error('événement absent : ' + type);
  };
  return { ws, events, wait };
}

describe('accusés de réception et de lecture', () => {
  let msg = '', seq = 0;
  it('prépare trois comptes', async () => {
    await owner.req('/api/setup', 'POST', { token: SETUP, nickname: 'Boss', secret: 'secret-du-boss' });
    await owner.hello();
    for (const [u, name] of [[alice, 'Alice'], [bob, 'Bob']] as const) {
      const t = (await owner.req('/api/admin/invitations', 'POST', {})).body.token;
      await u.req('/api/invite/accept', 'POST', { token: t, nickname: name, secret: `secret-de-${name}` });
      await u.hello();
    }
    general = (await owner.req('/api/bootstrap')).body.rooms[0].id;
    dm = (await alice.req(`/api/dm/${bob.id}`, 'POST', {})).body.roomId;
  });
  it('envoyé, puis reçu, puis lu — sans jamais confondre les trois', async () => {
    const r = await say(alice, general, 'Salut à tous');
    msg = r.body.id; seq = r.body.seq;
    expect(r.body.receipts).toMatchObject({ total: 2, delivered: 0, read: 0 });
    await bob.req('/api/bootstrap');
    let i = (await info(alice, msg)).body;
    const of = (u: User) => i.people.find((p: any) => p.userId === u.id);
    expect(of(bob).deliveredAt).toBeTruthy();
    expect(of(bob).readAt).toBeNull();
    expect(of(owner).deliveredAt).toBeNull();
    await bob.req(`/api/rooms/${general}/read`, 'POST', { seq });
    i = (await info(alice, msg)).body;
    expect(of(bob).readAt).toBeTruthy();
    expect(of(owner).readAt).toBeNull();
  });
  it('prévient l’auteur en temps réel et un appareil connecté confirme la réception', async () => {
    const a = socket(alice), o = socket(owner);
    await a.wait('hello'); await o.wait('hello');
    const r = await say(alice, general, 'Deuxième');
    await o.wait('message.created', (d) => d.id === r.body.id);
    o.ws.send(JSON.stringify({ type: 'delivered', roomId: general }));
    await a.wait('message.receipts', (d) => d.items.some((x: any) => x.id === r.body.id && x.delivered === 1));
    a.ws.close(); o.ws.close();
  });
  it('les informations sont réservées à l’auteur, même pour un propriétaire', async () => {
    expect((await info(bob, msg)).status).toBe(403);
    expect((await info(owner, msg)).status).toBe(403);
    const p = await say(alice, dm, 'Entre nous');
    expect((await info(owner, p.body.id)).status).toBe(404);
    expect((await info(alice, p.body.id)).body.people.map((x: any) => x.userId)).toEqual([bob.id]);
  });
  it('respecte la désactivation des confirmations de lecture', async () => {
    await bob.req('/api/me', 'PATCH', { prefs: { readReceipts: false } });
    const r = await say(alice, dm, 'Tu me lis ?');
    await bob.req(`/api/rooms/${dm}/read`, 'POST', { seq: r.body.seq });
    const p = (await info(alice, r.body.id)).body.people[0];
    expect(p).toMatchObject({ readAt: null, sharesReads: false });
    expect(p.deliveredAt).toBeTruthy();
    expect((await bob.req('/api/bootstrap')).body.rooms.find((x: any) => x.id === dm).unread).toBe(0);
    await bob.req('/api/me', 'PATCH', { prefs: { readReceipts: true } });
  });
});

describe('centre d’activités', () => {
  it('une seule activité par message : mention avant réponse, message privé', async () => {
    await owner.req('/api/notifications/read', 'POST', {});
    const mine = await say(owner, general, 'Question du chef');
    const a = socket(owner);
    await a.wait('hello');
    await say(alice, general, '@Boss, voici la réponse', { replyTo: mine.body.id });
    await a.wait('notification.new', (d) => d.kind === 'mention');
    let f = await feed(owner, '');
    expect(f.unread).toBe(1);
    expect(f.items[0]).toMatchObject({ kind: 'mention', actorId: alice.id, read: false });
    await say(alice, general, 'et encore', { replyTo: mine.body.id });
    f = await feed(owner, '');
    expect(f.items[0].kind).toBe('reply');
    a.ws.close();
  });
  it('reconnaît les mentions de surnoms avec symboles Unicode', async () => {
    await alice.req('/api/notifications/read', 'POST', {});
    const nickname = '꧁Kiraメ♡꧂';
    expect((await alice.req('/api/me', 'PATCH', { nickname })).status).toBe(200);
    const message = await say(bob, general, '@꧁Kiraメ♡꧂, tu es là ?');
    expect(message.status).toBe(200);
    const feedItems = (await feed(alice, '')).items;
    expect(feedItems[0]).toMatchObject({ kind: 'mention', actorId: bob.id, messageId: message.body.id });
    await alice.req('/api/me', 'PATCH', { nickname: 'Alice' });
  });
  it('dédoublonne les réactions et se marque lue avec la conversation', async () => {
    const m = await say(bob, general, 'Réagissez');
    await alice.req(`/api/messages/${m.body.id}/reactions`, 'POST', { emoji: '🔥' });
    await alice.req(`/api/messages/${m.body.id}/reactions`, 'POST', { emoji: '👑' });
    expect((await feed(bob, '')).items.filter((x) => x.messageId === m.body.id)).toHaveLength(1);
    await bob.req(`/api/rooms/${general}/read`, 'POST', { seq: m.body.seq });
    expect((await feed(bob, '')).items.filter((x) => x.messageId === m.body.id && !x.read)).toHaveLength(0);
  });
  it('préférences par salon, blocage et aperçu masqué', async () => {
    await owner.req('/api/notifications/read', 'POST', {});
    await owner.req(`/api/rooms/${general}/prefs`, 'PUT', { level: 'none' });
    await say(alice, general, '@Boss silence');
    expect((await feed(owner, '')).unread).toBe(0);
    await owner.req('/api/me', 'PATCH', { prefs: { priorityGroupNotifications: true } });
    await say(alice, general, '@Boss alerte prioritaire');
    expect((await feed(owner, '')).unread).toBe(1);
    await owner.req('/api/notifications/read', 'POST', {});
    await owner.req(`/api/rooms/${general}/prefs`, 'PUT', { level: 'all' });
    await owner.req(`/api/blocks/${alice.id}`, 'PUT', { kind: 'mute' });
    await say(alice, general, '@Boss encore');
    expect((await feed(owner, '')).unread).toBe(0);
    await owner.req(`/api/blocks/${alice.id}`, 'PUT', { kind: null });
    await owner.req('/api/me', 'PATCH', { prefs: { priorityGroupNotifications: false } });
    await owner.req('/api/me', 'PATCH', { prefs: { hidePreview: true } });
    await say(alice, general, '@Boss secret');
    expect((await feed(owner, '')).items[0].preview).toBeNull();
  });
  it('recherche et galerie ne révèlent jamais la conversation privée d’autrui', async () => {
    await say(alice, dm, 'motdepasse-licorne');
    expect((await alice.req('/api/search?q=licorne')).body).toHaveLength(1);
    expect((await owner.req('/api/search?q=licorne')).body).toHaveLength(0);
    expect((await owner.req(`/api/rooms/${dm}/media`)).status).toBe(404);
    expect((await owner.req(`/api/rooms/${dm}/prefs`, 'PUT', { level: 'none' })).status).toBe(404);
  });
  it('ouvre une conversation sur un message ancien précis', async () => {
    const first = await say(alice, general, 'repère');
    for (let i = 0; i < 25; i++) await say(owner, general, `suite ${i}`);
    const p = (await bob.req(`/api/rooms/${general}/messages?from=${first.body.seq}`)).body;
    expect(p.messages.some((m: any) => m.id === first.body.id)).toBe(true);
    expect(p.messages.at(-1).body).toBe('suite 24');
  });
});

describe('rôle applicatif limité (configuration de la PR #1)', () => {
  it('lit et écrit malgré la RLS, et démarre sans droits de propriétaire', async () => {
    const admin = new pg.Client({ connectionString: db_url() });
    await admin.connect();
    await admin.query(`DO $$ BEGIN
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='crazy_gang_app') THEN CREATE ROLE crazy_gang_app LOGIN; END IF; END $$;
      GRANT USAGE, CREATE ON SCHEMA public TO crazy_gang_app;
      DROP POLICY IF EXISTS crazy_gang_app_all ON schema_migrations`);
    const url = new URL(db_url()); url.username = 'crazy_gang_app';
    const app = createPool(loadConfig({ DATABASE_URL: url.href, DATABASE_SSL: 'off' } as NodeJS.ProcessEnv));
    // Avant la préparation par le propriétaire : la RLS cache tout au rôle limité.
    await expect(migrate(app)).rejects.toThrow();
    await migrate(s.db);
    await expect(migrate(app)).resolves.toBeUndefined();
    expect((await app.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(3);
    await app.query(`INSERT INTO app_settings VALUES('essai','1')`);
    await app.query(`INSERT INTO admin_audit_logs(action) VALUES('essai')`);
    await app.end(); await admin.end();
  });
});
