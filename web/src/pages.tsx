import { useEffect, useState } from 'react';
import { api } from './api';
import { Avatar, Modal, size } from './ui';
import type { Activity, Boot, Me, Member, Message, Room } from './types';

export const when = (iso: string) => {
  const d = new Date(iso), today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString('fr', today ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const WHAT: Record<Activity['kind'], string> = { mention: 't’a mentionné', reply: 't’a répondu', dm: 't’a écrit en privé', reaction: 'a réagi à ton message' };

type Common = { boot: Boot; title: (r: Room) => string; open: (roomId: string, from?: number) => void };

export function ActivityRow({ a, boot, title, open }: Common & { a: Activity }) {
  const who = boot.members.find((m) => m.id === a.actorId), room = boot.rooms.find((r) => r.id === a.roomId);
  return (
    <button className={'card activity' + (a.read ? '' : ' fresh')} onClick={() => open(a.roomId, a.seq)}>
      <Avatar m={who} size={38} />
      <span className="grow"><b>{who?.nickname || 'Un membre'}</b> {WHAT[a.kind]} {a.kind === 'reaction' && a.emoji}
        <small>{room && title(room)} · {when(a.at)}</small>{a.preview && <span className="preview">{a.preview}</span>}</span>
      {!a.read && <span className="pip" aria-label="non lu" />}
    </button>
  );
}

export function Home({ me, boot, online, activity, title, open, go, invite }: Common & { me: Me; online: string[]; activity: Activity[]; go: (s: 'messages' | 'explore' | 'activity') => void; invite: () => void }) {
  const unread = boot.rooms.filter((r) => r.unread > 0);
  const others = boot.members.filter((m) => m.id !== me.id && online.includes(m.id));
  const general = boot.rooms.find((r) => r.kind === 'general') || boot.rooms[0];
  return (
    <div className="page scroll">
      <section className="hero">
        <div className="orb" aria-hidden="true" />
        <img src="/logo.svg" alt="" width="64" height="64" />
        <div><h1>Salut {me.nickname}</h1><p className="muted">{boot.members.length} membres · {online.length} en ligne</p></div>
        <div className="quick">
          <button className="primary" onClick={() => open(general.id)}>Ouvrir le {general.name}</button>
          <button onClick={() => go('explore')}>🔍 Chercher</button>
          {me.role !== 'member' && <button onClick={invite}>➕ Inviter</button>}
        </div>
      </section>
      <div className="columns">
        <section><h3>À rattraper</h3>
          {unread.map((r) => <button key={r.id} className="card" onClick={() => open(r.id)}><span className="grow"><b>{title(r)}</b><small>{r.last?.body || '📎 Pièce jointe'}</small></span><span className="badge">{r.unread}</span></button>)}
          {!unread.length && <p className="empty">Tu es à jour.</p>}
        </section>
        <section><h3>Activités récentes</h3>
          {activity.slice(0, 4).map((a) => <ActivityRow key={a.id} a={a} boot={boot} title={title} open={open} />)}
          {!activity.length && <p className="empty">Les mentions, réponses et réactions apparaîtront ici.</p>}
        </section>
        <section><h3>En ligne maintenant</h3>
          <div className="faces">{others.map((m) => <span key={m.id} title={m.nickname}><Avatar m={m} online size={44} /><small>{m.nickname}</small></span>)}</div>
          {!others.length && <p className="empty">Personne d’autre pour le moment.</p>}
        </section>
      </div>
    </div>
  );
}

export function ActivityPage({ items, unread, boot, title, open }: Common & { items: Activity[] | null; unread: number }) {
  const [only, setOnly] = useState(false);
  const list = (items || []).filter((a) => !only || a.kind === 'mention' || a.kind === 'reply');
  return (
    <div className="page scroll">
      <div className="pagehead"><h1>Activités</h1>{unread > 0 && <button onClick={() => api('/notifications/read', 'POST', {})}>Tout marquer comme lu</button>}</div>
      <div className="tabs"><button className={only ? '' : 'on'} onClick={() => setOnly(false)}>Tout</button><button className={only ? 'on' : ''} onClick={() => setOnly(true)}>Mentions et réponses</button></div>
      {items === null ? <p className="muted">Chargement…</p> : list.map((a) => <ActivityRow key={a.id} a={a} boot={boot} title={title} open={(r, s) => { if (!a.read) void api('/notifications/read', 'POST', { ids: [a.id] }); open(r, s); }} />)}
      {items && !list.length && <p className="empty">Rien pour l’instant.</p>}
    </div>
  );
}

export function Explore({ me, boot, online, title, open, dm }: Common & { me: Me; online: string[]; dm: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    if (q.trim().length < 2) return setFound(null);
    const t = setTimeout(() => api(`/search?q=${encodeURIComponent(q.trim())}`).then(setFound).catch((e) => setError(e.message)), 300);
    return () => clearTimeout(t);
  }, [q]);
  const people = boot.members.filter((m) => m.id !== me.id && m.nickname.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="page scroll">
      <div className="pagehead"><h1>Explorer</h1></div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un membre, un message, un fichier" aria-label="Recherche globale" />
      {error && <p className="error">{error}</p>}
      <h3>Membres · {people.length}</h3>
      <div className="people">
        {people.map((m) => (
          <button key={m.id} className="card person" onClick={() => dm(m.id)} aria-label={`Message privé à ${m.nickname}`}>
            <Avatar m={m} online={online.includes(m.id)} size={46} /><span className="grow"><b>{m.nickname}</b><small>{m.status || (m.role === 'member' ? 'Membre' : m.role === 'owner' ? 'Propriétaire' : 'Admin')}</small></span>
          </button>
        ))}
      </div>
      {!people.length && <p className="empty">Aucun membre {q ? 'trouvé' : 'à part toi'}.</p>}
      {found && <><h3>Messages et fichiers · {found.length}</h3>
        {found.map((f) => { const r = boot.rooms.find((x) => x.id === f.roomId); return (
          <button key={f.id} className="card" onClick={() => open(f.roomId, f.seq)}>
            <span className="grow"><b>{boot.members.find((m) => m.id === f.userId)?.nickname || 'Ancien membre'}</b> <small>{r && title(r)} · {when(f.at)}</small><span className="preview">{f.file ? `📎 ${f.file}` : f.body}</span></span>
          </button>); })}
        {!found.length && <p className="empty">Aucun message trouvé.</p>}</>}
    </div>
  );
}

export function Details({ room, name, members, online, onClose, onLevel, onPinned, open }: { room: Room; name: string; members: Member[]; online: string[]; onClose: () => void; onLevel: (l: Room['level']) => void; onPinned: () => void; open: (roomId: string, from?: number) => void }) {
  const [media, setMedia] = useState<any[] | null>(null);
  useEffect(() => { api(`/rooms/${room.id}/media`).then(setMedia).catch(() => setMedia([])); }, [room.id]);
  return (
    <Modal title={`À propos de ${name}`} onClose={onClose}>
      <label>Notifications et sons de cette conversation
        <select value={room.level} onChange={(e) => onLevel(e.target.value as Room['level'])}>
          <option value="all">Tout</option><option value="mentions">Mentions et réponses seulement</option><option value="none">Muet</option>
        </select></label>
      <button onClick={onPinned}>📌 Messages épinglés</button>
      <h3>Participants · {members.length}</h3>
      {members.map((m) => <div key={m.id} className="line"><Avatar m={m} online={online.includes(m.id)} size={30} /><span className="grow">{m.nickname}</span></div>)}
      <h3>Médias et fichiers</h3>
      {media === null && <p className="muted">Chargement…</p>}
      <div className="gallery">
        {media?.map((a) => a.category === 'image' || a.category === 'gif'
          ? <button key={a.id} onClick={() => open(room.id, a.seq)} aria-label={a.filename}><img src={`/api/files/${a.id}`} alt="" loading="lazy" /></button>
          : <a key={a.id} href={`/api/files/${a.id}?download=1`} className="card">📎 {a.filename} <small>{size(a.size)}</small></a>)}
      </div>
      {media && !media.length && <p className="empty">Aucun fichier partagé ici.</p>}
    </Modal>
  );
}

export function MessageInfo({ m, members, onClose }: { m: Message; members: Member[]; onClose: () => void }) {
  const [info, setInfo] = useState<{ sentAt: string; people: { userId: string; deliveredAt: string | null; readAt: string | null; sharesReads: boolean }[] }>();
  const [error, setError] = useState('');
  useEffect(() => { api(`/messages/${m.id}/info`).then(setInfo).catch((e) => setError(e.message)); }, [m.id, m.receipts?.delivered, m.receipts?.read]);
  const full = (iso: string) => new Date(iso).toLocaleString('fr');
  const who = (id: string) => members.find((x) => x.id === id);
  const group = (label: string, list: NonNullable<typeof info>['people'], detail: (p: NonNullable<typeof info>['people'][number]) => string) => list.length > 0 && (
    <><h3>{label} · {list.length}</h3>{list.map((p) => <div key={p.userId} className="line"><Avatar m={who(p.userId)} size={30} /><span className="grow">{who(p.userId)?.nickname || 'Ancien membre'}<small>{detail(p)}</small></span></div>)}</>
  );
  return (
    <Modal title="Infos du message" onClose={onClose}>
      {error && <p className="error">{error}</p>}
      {!info && !error && <p className="muted">Chargement…</p>}
      {info && <>
        <p><b>Envoyé</b><br />{full(info.sentAt)}</p>
        {!info.people.length && <p className="empty">Aucun accusé enregistré (message antérieur à cette version, ou personne à prévenir).</p>}
        {group('Lu par', info.people.filter((p) => p.readAt), (p) => `Lu ${full(p.readAt!)}`)}
        {group('Reçu, pas encore lu', info.people.filter((p) => p.deliveredAt && !p.readAt), (p) => `Reçu ${full(p.deliveredAt!)}${p.sharesReads ? '' : ' · confirmation de lecture désactivée'}`)}
        {group('Pas encore reçu', info.people.filter((p) => !p.deliveredAt), () => 'En attente')}
      </>}
    </Modal>
  );
}
