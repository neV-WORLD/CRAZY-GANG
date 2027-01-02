import { ChevronRight, MessageCircle, Paperclip, Pin } from 'lucide-react';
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

export function Home({ me, boot, online, activity, title, open, go, invite, dm, onProfile }: Common & { me: Me; online: string[]; activity: Activity[]; go: (s: 'messages' | 'explore' | 'activity') => void; invite: () => void; dm: (id: string) => void; onProfile: (id: string) => void }) {
  const unread = boot.rooms.filter((r) => r.unread > 0);
  const others = boot.members.filter((m) => m.id !== me.id && online.includes(m.id) && !boot.blocks.some((b) => b.id === m.id));
  const portals = boot.rooms.filter((r) => r.kind !== 'dm').sort((a, b) => {
    const unreadOrder = Number(b.unread > 0) - Number(a.unread > 0);
    const recentOrder = Date.parse(b.last?.at || '1970-01-01') - Date.parse(a.last?.at || '1970-01-01');
    return unreadOrder || recentOrder;
  }).slice(0, 6);
  const general = boot.rooms.find((r) => r.kind === 'general') || boot.rooms[0];
  return (
    <div className="page scroll">
      <section className="hero hero-command">
        <div className="orb" aria-hidden="true" />
        <div className="hero-mark"><img src="/logo.svg" alt="" width="64" height="64" /></div>
        <div className="hero-copy">
          <span className="hero-kicker"><i className="live-led" /> QG PRIVÉ · {boot.groupName}</span>
          <h1>Salut {me.nickname}</h1>
          <p>Ton cercle, tes salons et tes échanges réunis au même endroit.</p>
        </div>
        <div className="hero-stats" aria-label="Activité du QG" aria-live="polite">
          <span><b>{online.length}</b><small>en ligne</small></span>
          <span><b>{portals.length}</b><small>salons</small></span>
          <span><b>{boot.members.length}</b><small>membres</small></span>
        </div>
        <div className="quick">
          <button className="primary" onClick={() => open(general.id)}>Ouvrir le {general.name}</button>
          <button onClick={() => go('explore')}>Explorer le réseau</button>
          {me.role !== 'member' && <button onClick={invite}>Inviter un membre</button>}
        </div>
      </section>

      <div className="lobby-grid">
        <section className="lobby-panel lobby-rooms">
          <div className="section-head">
            <div><small>ESPACES COMMUNS</small><h2>Portails du Gang</h2></div>
            <button onClick={() => go('messages')}>Tous les salons</button>
          </div>
          <div className="portal-grid">
            {portals.map((r) => {
              const author = boot.members.find((m) => m.id === r.last?.userId);
              return (
                <button key={r.id} className="portal-card" onClick={() => open(r.id)}>
                  <span className="portal-top"><span className="portal-icon">{r.emoji || '◈'}</span>{r.unread > 0 ? <span className="badge">{r.unread} non lu{r.unread > 1 ? 's' : ''}</span> : <span className="portal-open">ACCÈS OUVERT</span>}</span>
                  <strong>{title(r)}</strong>
                  <small>{r.last ? `${author?.nickname || 'Un membre'} · ${when(r.last.at)}` : 'Le salon attend son prochain échange.'}</small>
                  <span className="preview">{r.last?.body || 'Entrez dans la conversation.'}</span>
                </button>
              );
            })}
          </div>
          {!portals.length && <p className="empty">Les espaces du Gang apparaîtront ici.</p>}
        </section>

        <section className="lobby-panel lobby-presence">
          <div className="section-head">
            <div><small>PRÉSENCE EN TEMPS RÉEL</small><h2>Cercle connecté</h2></div>
            <span className="live-count"><i className="live-led" /> {others.length}</span>
          </div>
          <p className="lobby-intro">{others.length ? 'Ces membres sont disponibles dans le QG.' : 'Le QG est calme pour le moment.'}</p>
          <div className="presence-list">
            {others.slice(0, 8).map((m) => (
              <button key={m.id} className="presence-card" onClick={() => onProfile(m.id)} aria-label={`Consulter le profil de ${m.nickname}`}>
                <Avatar m={m} online size={42} />
                <span className="grow"><b>{m.nickname}</b><small>{m.status || 'En ligne maintenant'}</small></span>
                <span className="presence-arrow" aria-hidden="true"><ChevronRight /></span>
              </button>
            ))}
          </div>
          {others.length > 8 && <button className="link" onClick={() => go('explore')}>Voir les {others.length - 8} autres membres</button>}
          {!others.length && <button className="lobby-discover" onClick={() => go('explore')}>Explorer les membres</button>}
        </section>

        <section className="lobby-panel lobby-activity">
          <div className="section-head"><div><small>CE QUI SE PASSE</small><h2>Flux du QG</h2></div><button onClick={() => go('activity')}>Toutes les activités</button></div>
          {activity.slice(0, 4).map((a) => <ActivityRow key={a.id} a={a} boot={boot} title={title} open={open} />)}
          {!activity.length && <p className="empty">Les mentions, réponses et réactions apparaîtront ici.</p>}
        </section>

        <section className="lobby-panel lobby-inbox">
          <div className="section-head"><div><small>À NE PAS MANQUER</small><h2>À rattraper</h2></div><span className="live-count">{unread.reduce((n, r) => n + r.unread, 0)}</span></div>
          {unread.map((r) => <button key={r.id} className="card" onClick={() => open(r.id)}><span className="grow"><b>{title(r)}</b><small>{r.last?.body || 'Pièce jointe'}</small></span><span className="badge">{r.unread}</span></button>)}
          {!unread.length && <p className="empty">Tu es à jour. Rien ne t’attend.</p>}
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

export function Explore({ me, boot, online, title, open, dm, onProfile }: Common & { me: Me; online: string[]; dm: (id: string) => void; onProfile: (id: string) => void }) {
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
          <div key={m.id} className="card person">
            <button type="button" className="person-profile" onClick={() => onProfile(m.id)} aria-label={`Consulter le profil de ${m.nickname}`}>
              <Avatar m={m} online={online.includes(m.id)} size={46} /><span className="grow"><b>{m.nickname}</b><small>{m.status || (m.role === 'member' ? 'Membre' : m.role === 'owner' ? 'Propriétaire' : 'Admin')}</small></span>
            </button>
            <button type="button" className="person-message" onClick={() => dm(m.id)} aria-label={`Écrire à ${m.nickname}`}><MessageCircle /></button>
          </div>
        ))}
      </div>
      {!people.length && <p className="empty">Aucun membre {q ? 'trouvé' : 'à part toi'}.</p>}
      {found && <><h3>Messages et fichiers · {found.length}</h3>
        {found.map((f) => { const r = boot.rooms.find((x) => x.id === f.roomId); return (
          <button key={f.id} className="card" onClick={() => open(f.roomId, f.seq)}>
            <span className="grow"><b>{boot.members.find((m) => m.id === f.userId)?.nickname || 'Ancien membre'}</b> <small>{r && title(r)} · {when(f.at)}</small><span className="preview">{f.file ? <><Paperclip /> {f.file}</> : f.body}</span></span>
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
      <button onClick={onPinned}><Pin /> Messages épinglés</button>
      <h3>Participants · {members.length}</h3>
      {members.map((m) => <div key={m.id} className="line"><Avatar m={m} online={online.includes(m.id)} size={30} /><span className="grow">{m.nickname}</span></div>)}
      <h3>Médias et fichiers</h3>
      {media === null && <p className="muted">Chargement…</p>}
      <div className="gallery">
        {media?.map((a) => a.category === 'image' || a.category === 'gif'
          ? <button key={a.id} onClick={() => open(room.id, a.seq)} aria-label={a.filename}><img src={`/api/files/${a.id}`} alt="" loading="lazy" /></button>
          : <a key={a.id} href={`/api/files/${a.id}?download=1`} className="card"><Paperclip /> {a.filename} <small>{size(a.size)}</small></a>)}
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
