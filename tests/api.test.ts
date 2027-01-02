import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { start, SETUP } from './helpers.js';
import { contentMatches, declare } from '../server/files.js';
import { loadConfig } from '../server/config.js';

let s: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { s = await start(); });
afterAll(async () => { await s.stop(); });

class User {
  cookie = ''; csrf = ''; id = '';
  async req(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
    const r = await fetch(s.url + path, {
      method, redirect: 'manual',
      headers: { cookie: this.cookie, origin: s.url, ...(body ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' ? { 'x-csrf-token': this.csrf } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = r.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: r.status, body: (await r.json().catch(() => ({}))) as any, headers: r.headers };
  }
  async hello() { const r = await this.req('/api/me'); this.csrf = r.body.csrf; this.id = r.body.id; return r; }
}
const owner = new User(), alice = new User(), bob = new User();
let general = '', dm = '';
const cid = () => crypto.randomUUID();
const say = (u: User, room: string, body: string, extra: object = {}) => u.req(`/api/rooms/${room}/messages`, 'POST', { clientId: cid(), body, ...extra });
const invite = async (by = owner) => (await by.req('/api/admin/invitations', 'POST', {})).body.token as string;
const perm = (u: User, permissions: Record<string, boolean>) => owner.req(`/api/admin/members/${u.id}`, 'PATCH', { permissions });

function socket(u: User, origin = s.url) {
  const events: any[] = [];
  const ws = new WebSocket(s.url.replace('http', 'ws') + '/ws', { headers: { cookie: u.cookie, origin } });
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  const closed = new Promise<number>((r) => ws.on('close', r));
  const ready = new Promise<void>((ok) => { ws.on('message', () => ok()); ws.on('close', () => ok()); });
  const wait = async (type: string) => {
    for (let i = 0; i < 100; i++) { const e = events.find((x) => x.type === type); if (e) return e.data; await new Promise((r) => setTimeout(r, 20)); }
    throw new Error('événement absent : ' + type);
  };
  return { ws, events, closed, ready, wait };
}
async function sendFile(u: User, filename: string, data: Buffer, roomId = general, extra: object = {}) {
  const init = await u.req('/api/uploads', 'POST', { filename, size: data.length, roomId, ...extra });
  if (init.status !== 200) return init;
  for (let n = 1; n <= init.body.parts; n++) {
    const part = await u.req(`/api/uploads/${init.body.id}/parts/${n}`, 'POST', {});
    const put = await fetch(part.body.url, { method: 'PUT', body: new Uint8Array(data.subarray((n - 1) * init.body.partSize, n * init.body.partSize)) });
    expect(put.status).toBe(200);
  }
  return u.req(`/api/uploads/${init.body.id}/complete`, 'POST', {});
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('accès', () => {
  it('crée le propriétaire une seule fois, avec le bon code', async () => {
    expect((await owner.req('/api/setup', 'POST', { token: 'mauvais-code-mauvais-code', nickname: 'Boss', secret: 'secret-du-boss' })).status).toBe(403);
    expect((await owner.req('/api/setup', 'POST', { token: SETUP, nickname: 'Boss', secret: 'secret-du-boss' })).status).toBe(200);
    expect((await new User().req('/api/setup', 'POST', { token: SETUP, nickname: 'Pirate', secret: 'secret-pirate' })).status).toBe(409);
    await owner.hello();
    general = (await owner.req('/api/bootstrap')).body.rooms[0].id;
    expect(owner.cookie).toContain('cg=');
  });
  it('refuse un appel si les identifiants LiveKit serveur sont absents', async () => {
    const before = await s.db.query('SELECT count(*)::int AS n FROM calls');
    const invalid = await owner.req(`/api/rooms/${general}/calls`, 'POST', { kind: 'screen' });
    expect(invalid.status).toBe(400);
    const unavailable = await owner.req(`/api/rooms/${general}/calls`, 'POST', { kind: 'audio' });
    expect(unavailable.status).toBe(503);
    expect(unavailable.body.error).toContain('pas encore configurés');
    const after = await s.db.query('SELECT count(*)::int AS n FROM calls');
    expect(Number(after.rows[0].n)).toBe(Number(before.rows[0].n));
  });
  it('refuse un visiteur non invité', async () => {
    const v = new User();
    expect((await v.req('/api/bootstrap')).status).toBe(401);
    expect((await v.req(`/api/rooms/${general}/messages`)).status).toBe(401);
    expect((await v.req('/api/invite/accept', 'POST', { token: 'x'.repeat(43), nickname: 'Intrus', secret: 'secret-intrus' })).status).toBe(404);
    expect(await socket(v).closed).toBe(4001);
  });
  it('invitations à usage unique, surnoms uniques', async () => {
    const t = await invite();
    expect((await alice.req('/api/invite/accept', 'POST', { token: t, nickname: 'boss', secret: 'secret-alice' })).status).toBe(409);
    expect((await alice.req('/api/invite/accept', 'POST', { token: t, nickname: 'Alice', secret: 'secret-alice' })).status).toBe(200);
    expect((await new User().req('/api/invite/accept', 'POST', { token: t, nickname: 'Autre', secret: 'secret-autre' })).status).toBe(404);
    await bob.req('/api/invite/accept', 'POST', { token: await invite(), nickname: 'Bob', secret: 'secret-bob-1' });
    await alice.hello(); await bob.hello();
  });
  it('invitation révoquée refusée', async () => {
    const t = await invite();
    const list = (await owner.req('/api/admin/overview')).body.invitations;
    await owner.req(`/api/admin/invitations/${list[0].id}`, 'DELETE');
    expect((await new User().req('/api/invite/check', 'POST', { token: t })).status).toBe(404);
  });
  it('le surnom seul ne suffit pas ; secrets hachés en Argon2id', async () => {
    expect((await new User().req('/api/login', 'POST', { nickname: 'Alice', secret: '' })).status).toBe(401);
    expect((await new User().req('/api/login', 'POST', { nickname: 'alice', secret: 'secret-alice' })).status).toBe(200);
    const { rows } = await s.db.query('SELECT secret_hash FROM users');
    expect(rows.every((r) => r.secret_hash.startsWith('$argon2id$'))).toBe(true);
  });
  it('bloque après des essais répétés', async () => {
    const v = new User();
    await v.req('/api/invite/accept', 'POST', { token: await invite(), nickname: 'Cible', secret: 'secret-cible' });
    for (let i = 0; i < 5; i++) await new User().req('/api/login', 'POST', { nickname: 'Cible', secret: 'faux' });
    expect((await new User().req('/api/login', 'POST', { nickname: 'Cible', secret: 'secret-cible' })).status).toBe(429);
  });
  it('CSRF et origine étrangère refusés', async () => {
    expect((await alice.req(`/api/rooms/${general}/messages`, 'POST', { clientId: cid(), body: 'x' }, { 'x-csrf-token': 'faux' })).status).toBe(403);
    expect((await alice.req(`/api/rooms/${general}/messages`, 'POST', { clientId: cid(), body: 'x' }, { origin: 'https://pirate.example' })).status).toBe(403);
    expect(await socket(alice, 'https://pirate.example').closed).toBe(4003);
  });
});

describe('messagerie', () => {
  it('temps réel entre deux membres', async () => {
    const a = socket(alice), b = socket(bob);
    await Promise.all([a.ready, b.ready]);
    await say(alice, general, 'Salut le gang', { expression: 'rire' });
    expect((await b.wait('message.created')).body).toBe('Salut le gang');
    a.ws.send(JSON.stringify({ type: 'typing', roomId: general }));
    expect((await b.wait('member.typing')).userId).toBe(alice.id);
    a.ws.close(); b.ws.close();
  });
  it('messages identiques conservés, reprise idempotente, ordre respecté', async () => {
    await say(alice, general, 'encore'); await say(alice, general, 'encore');
    const clientId = cid();
    const r = await Promise.all([1, 2, 3].map(() => bob.req(`/api/rooms/${general}/messages`, 'POST', { clientId, body: 'une fois' })));
    expect(r.filter((x) => x.status === 200).length).toBeGreaterThan(0);
    const { messages } = (await bob.req(`/api/rooms/${general}/messages`)).body;
    expect(messages.filter((m: any) => m.body === 'encore')).toHaveLength(2);
    expect(messages.filter((m: any) => m.body === 'une fois')).toHaveLength(1);
    expect(messages.map((m: any) => m.seq)).toEqual([...messages.map((m: any) => m.seq)].sort((x, y) => x - y));
  });
  it('pagination et recherche', async () => {
    for (let i = 0; i < 45; i++) await say(owner, general, `historique ${i}`);
    const page = (await alice.req(`/api/rooms/${general}/messages`)).body;
    expect(page.messages).toHaveLength(40); expect(page.more).toBe(true);
    expect((await alice.req(`/api/rooms/${general}/messages?before=${page.messages[0].seq}`)).body.messages.length).toBeGreaterThan(0);
    expect((await alice.req(`/api/rooms/${general}/messages?q=Salut`)).body.messages).toHaveLength(1);
    expect((await alice.req(`/api/rooms/${general}/messages?q=%25`)).body.messages).toHaveLength(0);
  });
  it('réponse, réactions répétées, modification et suppression', async () => {
    const m = (await say(alice, general, 'original')).body;
    expect((await say(bob, general, 'réponse', { replyTo: m.id })).body.quote.body).toBe('original');
    await bob.req(`/api/messages/${m.id}/reactions`, 'POST', { emoji: '🔥' });
    const two = await bob.req(`/api/messages/${m.id}/reactions`, 'POST', { emoji: '🔥' });
    expect(two.body.reactions[0].count).toBe(2);
    expect((await bob.req(`/api/messages/${m.id}/reactions?emoji=${encodeURIComponent('🔥')}`, 'DELETE')).body.reactions[0].count).toBe(1);
    for (const emoji of ['🇧🇯', '👨‍👩‍👧‍👦', '1️⃣', '👍🏿', '🫯']) expect((await alice.req(`/api/messages/${m.id}/reactions`, 'POST', { emoji })).status).toBe(200);
    for (const emoji of ['a', '🔥🔥', '<b>']) expect((await alice.req(`/api/messages/${m.id}/reactions`, 'POST', { emoji })).status).toBe(400);
    expect((await bob.req(`/api/messages/${m.id}`, 'PATCH', { body: 'piraté' })).status).toBe(403);
    expect((await bob.req(`/api/messages/${m.id}`, 'DELETE')).status).toBe(403);
    expect((await alice.req(`/api/messages/${m.id}`, 'PATCH', { body: 'modifié' })).body.body).toBe('modifié');
    expect((await alice.req(`/api/messages/${m.id}`, 'DELETE')).body.body).toBe('');
  });
  it('les DM sont invisibles aux autres, même au propriétaire', async () => {
    dm = (await alice.req(`/api/dm/${bob.id}`, 'POST', {})).body.roomId;
    const o = socket(owner); await o.ready;
    const m = (await say(alice, dm, 'secret entre nous')).body;
    await new Promise((r) => setTimeout(r, 150));
    expect(o.events.some((e) => e.type === 'message.created')).toBe(false);
    o.ws.close();
    expect((await owner.req(`/api/rooms/${dm}/messages`)).status).toBe(404);
    expect((await say(owner, dm, 'intrusion')).status).toBe(404);
    expect((await owner.req(`/api/messages/${m.id}/reactions`, 'POST', { emoji: '🔥' })).status).toBe(404);
    expect(JSON.stringify((await owner.req('/api/admin/export')).body)).not.toContain('secret entre nous');
    expect((await bob.req(`/api/rooms/${dm}/messages`)).body.messages[0].body).toBe('secret entre nous');
  });
  it('blocage en message privé', async () => {
    await bob.req(`/api/blocks/${alice.id}`, 'PUT', { kind: 'block' });
    expect((await say(alice, dm, 'allô ?')).status).toBe(403);
    await bob.req(`/api/blocks/${alice.id}`, 'PUT', { kind: null });
  });
});

describe('permissions et administration', () => {
  it('un membre n’accède pas à l’administration', async () => {
    expect((await alice.req('/api/admin/overview')).status).toBe(403);
    expect((await alice.req('/api/admin/invitations', 'POST', {})).status).toBe(403);
    expect((await alice.req('/api/admin/export')).status).toBe(403);
  });
  it('les droits retirés sont appliqués par le serveur', async () => {
    await perm(bob, { send_links: false, send_images: false, repeat: false });
    expect((await say(bob, general, 'https://exemple.fr')).status).toBe(403);
    expect((await sendFile(bob, 'a.png', PNG)).status).toBe(403);
    await say(bob, general, 'deux fois');
    expect((await say(bob, general, 'deux fois')).status).toBe(403);
    await perm(bob, { send_links: true, send_images: true, repeat: true, send_text: false });
    expect((await say(bob, general, 'muet')).status).toBe(403);
    await perm(bob, { send_text: true });
  });
  it('un administrateur délégué ne touche pas au propriétaire', async () => {
    await owner.req(`/api/admin/members/${alice.id}`, 'PATCH', { role: 'admin' });
    expect((await alice.req(`/api/admin/members/${owner.id}`, 'PATCH', { status: 'suspended' })).status).toBe(403);
    expect((await alice.req('/api/admin/invitations', 'POST', { userId: owner.id })).status).toBe(403);
    expect((await alice.req(`/api/admin/members/${bob.id}`, 'PATCH', { role: 'admin' })).status).toBe(403);
    await owner.req(`/api/admin/members/${alice.id}`, 'PATCH', { role: 'member' });
  });
  it('salons thématiques activables', async () => {
    const room = (await owner.req('/api/admin/overview')).body.rooms.find((r: any) => r.name === 'Gaming Zone');
    expect((await say(alice, room.id, 'gg')).status).toBe(404);
    await owner.req('/api/admin/rooms/' + room.id, 'PATCH', { enabled: true });
    expect((await say(alice, room.id, 'gg')).status).toBe(200);
  });
  it('nom du groupe et des salons : caractères Unicode décoratifs acceptés, contrôles rejetés', async () => {
    expect((await owner.req('/api/status')).body.groupName).toBe('CRΛZYメGΛNG');
    const groupName = 'CRΛZYメGΛNG ✦';
    expect((await owner.req('/api/admin/settings', 'PATCH', { groupName })).status).toBe(200);
    expect((await owner.req('/api/status')).body.groupName).toBe(groupName);
    expect((await owner.req('/api/bootstrap')).body.groupName).toBe(groupName);
    expect((await alice.req('/api/admin/settings', 'PATCH', { groupName })).status).toBe(403);
    expect((await owner.req('/api/admin/settings', 'PATCH', { groupName: 'Nom' + String.fromCharCode(10) + 'interrompu' })).status).toBe(400);
    const created = await owner.req('/api/admin/rooms', 'POST', { name: '乂 Otaku・Zone ✦' });
    expect(created.status).toBe(200);
    let room = (await owner.req('/api/admin/overview')).body.rooms.find((r: any) => r.name === '乂 Otaku・Zone ✦');
    expect(room).toBeTruthy();
    expect((await owner.req('/api/admin/rooms/' + room.id, 'PATCH', { name: '亗 NightメMode ☾' })).status).toBe(200);
    room = (await owner.req('/api/admin/overview')).body.rooms.find((r: any) => r.id === room.id);
    expect(room.name).toBe('亗 NightメMode ☾');
    expect((await owner.req('/api/admin/rooms/' + room.id, 'PATCH', { name: 'A' + String.fromCharCode(10) + 'B' })).status).toBe(400);
    expect((await owner.req('/api/admin/rooms/' + room.id, 'PATCH', { name: '😀'.repeat(41) })).status).toBe(400);
    await owner.req('/api/admin/settings', 'PATCH', { groupName: 'CRΛZYメGΛNG' });
  });
  it('surnoms : lettres stylisées, symboles Unicode et connexion compatibles', async () => {
    const original = (await owner.req('/api/me')).body.nickname;
    const decorated = '꧁Névメ♡22꧂';
    expect((await owner.req('/api/me', 'PATCH', { nickname: decorated })).status).toBe(200);
    expect((await owner.req('/api/me')).body.nickname).toBe(decorated);
    expect((await new User().req('/api/login', 'POST', { nickname: decorated, secret: 'secret-du-boss' })).status).toBe(200);
    expect((await owner.req('/api/me', 'PATCH', { nickname: 'Nom' + String.fromCharCode(10) + 'coupé' })).status).toBe(400);
    expect((await owner.req('/api/me', 'PATCH', { nickname: 'A'.repeat(25) })).status).toBe(400);
    expect((await owner.req('/api/me', 'PATCH', { nickname: 'Nom' + String.fromCharCode(0x202e) })).status).toBe(400);
    await owner.req('/api/me', 'PATCH', { nickname: original });
  });
});

describe('médias', () => {
  it('associe une photo de profil uniquement au membre qui l’a téléversée', async () => {
    const avatar = await sendFile(alice, 'avatar.png', PNG, general, { purpose: 'avatar' });
    expect(avatar.status).toBe(200);
    expect((await alice.req('/api/me', 'PATCH', { avatar: avatar.body.id })).status).toBe(200);
    expect((await alice.req('/api/me')).body.avatar).toBe(avatar.body.id);
    expect((await bob.req('/api/me', 'PATCH', { avatar: avatar.body.id })).status).toBe(400);
    expect((await alice.req('/api/me', 'PATCH', { avatar: null })).status).toBe(200);
    expect((await alice.req('/api/me')).body.avatar).toBeNull();
  });
  it('envoie, attache et télécharge ; DM protégé', async () => {
    const up = await sendFile(alice, 'photo.png', PNG, dm);
    expect(up.status).toBe(200);
    expect((await say(alice, dm, '', { attachments: [up.body.id] })).status).toBe(200);
    const dl = await bob.req(`/api/files/${up.body.id}`);
    expect(dl.status).toBe(302);
    const file = Buffer.from(await (await fetch(dl.headers.get('location')!)).arrayBuffer());
    expect(file.equals(PNG)).toBe(true);
    expect((await owner.req(`/api/files/${up.body.id}`)).status).toBe(404);
  });
  it('gros fichier en plusieurs segments, avec reprise', async () => {
    const data = Buffer.alloc(9 * 1024 * 1024, 'a');
    const init = (await alice.req('/api/uploads', 'POST', { filename: 'gros.txt', size: data.length, roomId: general })).body;
    expect(init.parts).toBe(2);
    const one = (await alice.req(`/api/uploads/${init.id}/parts/1`, 'POST', {})).body;
    await fetch(one.url, { method: 'PUT', body: new Uint8Array(data.subarray(0, init.partSize)) });
    expect((await alice.req(`/api/uploads/${init.id}/complete`, 'POST', {})).status).toBe(409);
    expect((await alice.req(`/api/uploads/${init.id}`)).body.done).toEqual([1]);
    const two = (await alice.req(`/api/uploads/${init.id}/parts/2`, 'POST', {})).body;
    await fetch(two.url, { method: 'PUT', body: new Uint8Array(data.subarray(init.partSize)) });
    expect((await alice.req(`/api/uploads/${init.id}/complete`, 'POST', {})).status).toBe(200);
  });
  it('refuse exécutables, extensions trompeuses, tailles et quota', async () => {
    for (const f of ['v.exe', 'v.js', 'v.html', 'v.svg', 'v.sh']) expect((await sendFile(alice, f, PNG)).status).toBe(415);
    expect((await sendFile(alice, 'faux.pdf', PNG)).status).toBe(415);
    expect((await sendFile(alice, 'faux.jpg', Buffer.from('MZ programme'))).status).toBe(415);
    expect((await sendFile(alice, 'page.txt', Buffer.from('<!doctype html><script>x</script>'))).status).toBe(415);
    expect((await alice.req('/api/uploads', 'POST', { filename: 'x.mp4', size: 21_000_000, roomId: general })).status).toBe(413);
    const big = () => alice.req('/api/uploads', 'POST', { filename: 'x.mp4', size: 19_000_000, roomId: general });
    expect((await big()).status).toBe(200);
    expect((await big()).status).toBe(507);
  });
  it('détection de contenu', async () => {
    expect(declare('a.exe', false)).toBeNull();
    expect(await contentMatches('png', PNG, PNG)).toBe(true);
    expect(await contentMatches('docx', Buffer.from('PK\x03\x04 simple zip'), Buffer.from(''))).toBe(false);
  });
});

describe('révocation', () => {
  it('suspendre coupe immédiatement sessions et WebSocket', async () => {
    const b = socket(bob); await b.ready;
    await owner.req(`/api/admin/members/${bob.id}`, 'PATCH', { status: 'suspended' });
    expect(await b.closed).toBe(4001);
    expect((await bob.req('/api/me')).status).toBe(401);
    expect((await new User().req('/api/login', 'POST', { nickname: 'Bob', secret: 'secret-bob-1' })).status).toBe(403);
    await owner.req(`/api/admin/members/${bob.id}`, 'PATCH', { status: 'active' });
  });
  it('réinitialisation d’accès par invitation', async () => {
    const t = (await owner.req('/api/admin/invitations', 'POST', { userId: bob.id })).body.token;
    const n = new User();
    expect((await n.req('/api/invite/accept', 'POST', { token: t, secret: 'nouveau-secret' })).status).toBe(200);
    expect((await new User().req('/api/login', 'POST', { nickname: 'Bob', secret: 'secret-bob-1' })).status).toBe(401);
  });
  it('en-têtes de sécurité et santé', async () => {
    const r = await fetch(s.url + '/healthz');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-security-policy')).toContain("default-src 'self'");
    const csp = r.headers.get('content-security-policy') || '';
    expect(csp).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
    expect(csp).toContain("font-src 'self' https://fonts.gstatic.com data:");
    expect(csp).not.toContain("unsafe-eval");
  });
});


describe('configuration Neon', () => {
  it('lit les identifiants Object Storage Neon et conserve le bucket privé côté serveur', () => {
    const c = loadConfig({
      DATABASE_URL: 'postgresql://app:secret@ep-example-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require',
      AWS_ENDPOINT_URL_S3: 'https://br-example.storage.c-1.eu-central-1.aws.neon.tech',
      AWS_REGION: 'eu-central-1',
      AWS_ACCESS_KEY_ID: 'access-key-test',
      AWS_SECRET_ACCESS_KEY: 'secret-key-test',
      NEON_STORAGE_BUCKET: 'crazy-gang-media',
    });
    expect(c.objectStorage).toEqual({
      endpoint: 'https://br-example.storage.c-1.eu-central-1.aws.neon.tech',
      bucket: 'crazy-gang-media',
      accessKeyId: 'access-key-test',
      secretAccessKey: 'secret-key-test',
      region: 'eu-central-1',
    });
    expect(c.databaseSsl).toBe(true);
  });

  it('conserve la compatibilité avec les anciennes variables Cloudflare R2', () => {
    const c = loadConfig({
      DATABASE_URL: 'postgresql://app:secret@localhost/neondb',
      R2_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
      R2_BUCKET: 'old-bucket',
      R2_ACCESS_KEY_ID: 'old-access',
      R2_SECRET_ACCESS_KEY: 'old-secret',
    });
    expect(c.objectStorage?.bucket).toBe('old-bucket');
    expect(c.objectStorage?.region).toBe('auto');
  });

  it('désactive proprement les médias quand aucun identifiant S3 complet est présent', () => {
    const c = loadConfig({ DATABASE_URL: 'postgresql://app:secret@localhost/neondb' });
    expect(c.objectStorage).toBeNull();
  });
});


describe('expérience communautaire', () => {
  it('admission sur demande : refus réservé aux admins, approbation et invitation à usage unique', async () => {
    const visitor = new User();
    const request = await visitor.req('/api/access-requests', 'POST', {
      nickname: 'VisiteurTest',
      contact: '',
      reason: 'Je souhaite rejoindre cette communauté privée.',
    });
    expect(request.status).toBe(200);
    expect((await alice.req('/api/admin/access-requests')).status).toBe(403);
    const list = await owner.req('/api/admin/access-requests');
    expect(list.status).toBe(200);
    const item = list.body.requests.find((r: any) => r.nickname === 'VisiteurTest');
    expect(item).toBeTruthy();
    const approved = await owner.req('/api/admin/access-requests/' + item.id + '/decision', 'POST', { decision: 'approve' });
    expect(approved.status).toBe(200);
    const token = String(approved.body.path).split('=')[1];
    expect(token).toBeTruthy();
    const checked = await visitor.req('/api/invite/check', 'POST', { token });
    expect(checked.status).toBe(200);
    expect(checked.body.nickname).toBe('VisiteurTest');
    expect((await visitor.req('/api/invite/accept', 'POST', { token, nickname: 'AutreVisiteur', secret: 'secret-autre-visiteur' })).status).toBe(404);
    expect((await visitor.req('/api/invite/accept', 'POST', { token, nickname: 'VisiteurTest', secret: 'secret-visiteur-test' })).status).toBe(200);
    expect((await new User().req('/api/invite/accept', 'POST', { token, nickname: 'AutreVisiteur', secret: 'secret-autre-visiteur' })).status).toBe(404);
  });

  it('sous-salons hiérarchisés : seuls les admins peuvent les créer et le parent contrôle leur accès', async () => {
    expect((await alice.req('/api/admin/rooms', 'POST', { name: 'Sous-salon interdit' })).status).toBe(403);
    expect((await owner.req('/api/admin/rooms', 'POST', { name: 'Zone communautaire test' })).status).toBe(200);
    const overview = (await owner.req('/api/admin/overview')).body;
    const parent = overview.rooms.find((r: any) => r.name === 'Zone communautaire test');
    expect(parent).toBeTruthy();
    expect((await owner.req('/api/admin/rooms', 'POST', { name: 'Espace enfant test', parentRoomId: parent.id })).status).toBe(200);
    const boot = await alice.req('/api/bootstrap');
    const child = boot.body.rooms.find((r: any) => r.name === 'Espace enfant test');
    expect(child?.parentId).toBe(parent.id);
    expect((await say(alice, child.id, 'Message dans le sous-salon')).status).toBe(200);
    await owner.req('/api/admin/rooms/' + parent.id, 'PATCH', { enabled: false });
    expect((await alice.req('/api/rooms/' + child.id + '/messages')).status).toBe(404);
    await owner.req('/api/admin/rooms/' + parent.id, 'PATCH', { enabled: true });
    expect((await alice.req('/api/rooms/' + child.id + '/messages')).status).toBe(200);
  });

  it('profils publics : le statut et la biographie sont visibles, les secrets ne le sont jamais', async () => {
    const bio = 'Présentation publique du propriétaire.';
    expect((await owner.req('/api/me', 'PATCH', { bio })).status).toBe(200);
    const profile = await alice.req('/api/members/' + owner.id + '/profile');
    expect(profile.status).toBe(200);
    expect(profile.body.bio).toBe(bio);
    expect(profile.body.nickname).toBe('Boss');
    expect(profile.body).not.toHaveProperty('secret_hash');
    expect(profile.body).not.toHaveProperty('csrf');
    await owner.req('/api/me', 'PATCH', { bio: '' });
  });

  it('événements : publication, inscription, annonce épinglée et programmation', async () => {
    const future = new Date(Date.now() + 3_600_000).toISOString();
    const event = await owner.req('/api/admin/community/posts', 'POST', {
      kind: 'event', title: 'Rencontre test', body: 'Événement de contrôle automatisé.',
      startsAt: future, location: 'En ligne', publishAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(event.status).toBe(200);
    expect(event.body.publishedAt).toBeTruthy();
    expect((await alice.req('/api/community/posts/' + event.body.id + '/rsvp', 'PUT', { status: 'going' })).status).toBe(200);
    let community = await alice.req('/api/community');
    const visibleEvent = community.body.posts.find((p: any) => p.id === event.body.id);
    expect(visibleEvent.myRsvp).toBe('going');
    expect(visibleEvent.going).toBe(1);

    const announcement = await owner.req('/api/admin/community/posts', 'POST', {
      kind: 'announcement', title: 'Annonce test', body: 'Annonce officielle de contrôle.',
      publishAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(announcement.status).toBe(200);
    const pinned = await owner.req('/api/admin/community/posts/' + announcement.body.id + '/pin', 'POST', {});
    expect(pinned.status).toBe(200);
    expect(pinned.body.pinnedAt).toBeTruthy();
    community = await alice.req('/api/community');
    expect(community.body.posts.find((p: any) => p.id === announcement.body.id).pinnedAt).toBeTruthy();

    const scheduled = await owner.req('/api/admin/community/posts', 'POST', {
      kind: 'announcement', title: 'Annonce programmée', body: 'Publication différée de contrôle.',
      publishAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect(scheduled.status).toBe(200);
    expect(scheduled.body.publishedAt).toBeNull();
    community = await alice.req('/api/community');
    expect(community.body.posts.some((p: any) => p.id === scheduled.body.id)).toBe(false);
    const queue = await owner.req('/api/admin/community/scheduled');
    expect(queue.body.some((p: any) => p.id === scheduled.body.id)).toBe(true);
    expect((await alice.req('/api/admin/community/scheduled')).status).toBe(403);
  });

  it('un membre peut proposer un événement, mais pas le publier sans validation', async () => {
    const proposal = await alice.req('/api/community/proposals', 'POST', {
      title: 'Proposition communautaire',
      body: 'Une rencontre proposée par un membre.',
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      location: 'En ligne', roomId: null,
    });
    expect(proposal.status).toBe(200);
    expect((await alice.req('/api/admin/community/proposals')).status).toBe(403);
    const pending = await owner.req('/api/admin/community/proposals');
    expect(pending.body.some((p: any) => p.id === proposal.body.id)).toBe(true);
    expect((await alice.req('/api/admin/community/proposals/' + proposal.body.id + '/decision', 'POST', { decision: 'approve' })).status).toBe(403);
    expect((await owner.req('/api/admin/community/proposals/' + proposal.body.id + '/decision', 'POST', { decision: 'approve' })).status).toBe(200);
    const community = await alice.req('/api/community');
    expect(community.body.posts.some((p: any) => p.id === proposal.body.id)).toBe(true);
  });

  it('fonds, flux RSS et notifications respectent les permissions et valeurs par défaut', async () => {
    const prefs = await s.db.query("SELECT prefs->>'notify' AS notify FROM users WHERE id=$1", [alice.id]);
    expect(prefs.rows[0]?.notify).toBe('true');

    expect((await alice.req('/api/uploads', 'POST', { filename: 'fond.png', size: PNG.length, purpose: 'background' })).status).toBe(403);
    expect((await alice.req('/api/admin/appearance/global', 'PATCH', { attachmentId: null })).status).toBe(403);
    expect((await alice.req(`/api/admin/appearance/rooms/${general}`, 'PATCH', { attachmentId: null })).status).toBe(403);
    expect((await alice.req('/api/admin/news-sources')).status).toBe(403);
    expect((await alice.req('/api/admin/news-sources/ign', 'PATCH', { enabled: false })).status).toBe(403);

    const image = await sendFile(owner, 'fond-admin.png', PNG, general, { purpose: 'background' });
    expect(image.status).toBe(200);
    const attachmentId = image.body.id;
    expect((await owner.req('/api/admin/appearance/global', 'PATCH', { attachmentId, position: 'center', size: 'cover' })).status).toBe(200);
    expect((await owner.req(`/api/admin/appearance/rooms/${general}`, 'PATCH', { attachmentId, position: 'top', size: 'contain' })).status).toBe(200);

    const global = await s.db.query('SELECT global_background_attachment_id FROM app_appearance WHERE singleton=true');
    expect(global.rows[0].global_background_attachment_id).toBe(attachmentId);
    const room = await s.db.query('SELECT background_attachment_id FROM room_appearance WHERE room_id=$1', [general]);
    expect(room.rows[0].background_attachment_id).toBe(attachmentId);
    expect((await alice.req(`/api/files/${attachmentId}`)).status).toBe(302);

    const sources = await owner.req('/api/admin/news-sources');
    expect(sources.status).toBe(200);
    expect(sources.body.some((source: any) => source.id === 'ign')).toBe(true);
    expect(sources.body.every((source: any) => !('feed_url' in source))).toBe(true);
    expect((await owner.req('/api/admin/news-sources/ign', 'PATCH', { enabled: false })).status).toBe(200);
    expect((await owner.req('/api/admin/news-sources/ign', 'PATCH', { enabled: true })).status).toBe(200);
    const community = await alice.req('/api/community');
    expect(community.body.sources.some((source: any) => source.id === 'ign')).toBe(true);
    expect(community.body.sources.every((source: any) => !('feed_url' in source))).toBe(true);

    await owner.req('/api/admin/appearance/global', 'PATCH', { attachmentId: null });
    await owner.req(`/api/admin/appearance/rooms/${general}`, 'PATCH', { attachmentId: null });
  });
});
