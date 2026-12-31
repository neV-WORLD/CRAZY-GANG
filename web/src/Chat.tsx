import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, safeGet, safeSet } from './api';
import { Avatar, InstallGuide, Modal } from './ui';
import MessageItem from './MessageItem';
import Composer, { type Outgoing } from './Composer';
import Settings from './Settings';
import Admin from './Admin';
import type { Boot, Me, Message, Room } from './types';

const merge = (list: Message[], m: Message) => {
  const i = list.findIndex((x) => x.id === m.id);
  if (i >= 0) return list.map((x) => (x.id === m.id ? m : x));
  return [...list, m].sort((a, b) => a.seq - b.seq);
};
let audio: AudioContext | undefined;
function beep() {
  try {
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; g.gain.value = 0.04; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.08);
  } catch { /* son indisponible */ }
}

export default function Chat({ me, reload, onLogout }: { me: Me; reload: () => void; onLogout: () => void }) {
  const [boot, setBoot] = useState<Boot>();
  const [roomId, setRoomId] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [more, setMore] = useState(false);
  const [pending, setPending] = useState<Outgoing[]>(() => { try { return JSON.parse(safeGet(`cg-queue:${me.id}`) || '[]'); } catch { return []; } });
  const [online, setOnline] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [reads, setReads] = useState<Record<string, number>>({});
  const [view, setView] = useState<'' | 'menu' | 'settings' | 'admin' | 'search' | 'pinned' | 'install'>('');
  const [reply, setReply] = useState<Message | null>(null);
  const [toast, setToast] = useState('');
  const current = useRef('');
  const socket = useRef<WebSocket | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const bootRef = useRef<Boot>(undefined);

  const notice = useCallback((t: string) => { setToast(t); setTimeout(() => setToast(''), 5000); }, []);
  const fail = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) onLogout();
    else notice((e as Error).message);
  }, [notice, onLogout]);

  const refresh = useCallback(async () => {
    const b = await api<Boot>('/bootstrap');
    bootRef.current = b; setBoot(b); setOnline(b.online);
    if (!b.rooms.some((r) => r.id === current.current)) open(b.rooms[0].id);
  }, []); // eslint-disable-line

  const open = useCallback(async (id: string) => {
    current.current = id; stick.current = true;
    setRoomId(id); setMessages([]); setReply(null); setView(''); setReads({}); setTyping({});
    try {
      const [p, r] = await Promise.all([api(`/rooms/${id}/messages`), api(`/rooms/${id}/reads`)]);
      if (current.current !== id) return;
      setMessages(p.messages); setMore(p.more);
      setReads(Object.fromEntries(r.map((x: any) => [x.userId, x.seq])));
    } catch (e) { fail(e); }
  }, [fail]);

  // File d'envoi : conservée localement, identifiant client unique, donc aucun doublon à la reprise.
  const queue = useRef(pending);
  const save = (next: Outgoing[]) => { queue.current = next; setPending(next); safeSet(`cg-queue:${me.id}`, next.length ? JSON.stringify(next) : ''); };
  const flushing = useRef(false);
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      for (let o = queue.current.find((x) => !x.error); o; o = queue.current.find((x) => !x.error)) {
        try {
          const { roomId: rid, error: _e, ...body } = o;
          const m = await api<Message>(`/rooms/${rid}/messages`, 'POST', body);
          if (current.current === rid) setMessages((l) => merge(l, m));
          save(queue.current.filter((x) => x.clientId !== o!.clientId));
        } catch (e) {
          if (e instanceof ApiError && e.status !== 429 && e.status < 500) save(queue.current.map((x) => (x.clientId === o!.clientId ? { ...x, error: e.message } : x)));
          else { if (e instanceof ApiError) notice(e.message); setTimeout(flush, 5000); break; }
        }
      }
    } finally { flushing.current = false; }
  }, [notice]); // eslint-disable-line
  const submit = (o: Outgoing) => { stick.current = true; save([...queue.current, o]); setReply(null); flush(); };

  useEffect(() => {
    let closed = false, delay = 1000, timer: number;
    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      socket.current = ws;
      ws.onopen = async () => {
        delay = 1000; setConnected(true);
        const id = current.current;
        await refresh().catch(fail);
        // Rattrapage : recharge la page la plus récente (nouveaux, modifiés, supprimés).
        if (id && current.current === id) api(`/rooms/${id}/messages`).then((p) => { if (current.current === id) setMessages((l) => p.messages.reduce(merge, l)); }).catch(fail);
        flush();
      };
      ws.onmessage = (ev) => {
        const { type, data } = JSON.parse(ev.data);
        const here = data?.room_id === current.current;
        if (type === 'member.presence' || type === 'hello') setOnline(data.online);
        else if (type === 'member.session_revoked') onLogout();
        else if (type === 'room.updated') refresh().catch(fail);
        else if (type === 'permission.updated') { reload(); refresh().catch(fail); }
        else if (type === 'member.typing') { if (data.roomId === current.current) setTyping((t) => ({ ...t, [data.userId]: Date.now() })); }
        else if (type === 'message.acknowledged') { if (data.roomId === current.current) setReads((r) => ({ ...r, [data.userId]: data.seq })); }
        else if (type === 'message.created') {
          if (here) { setMessages((l) => merge(l, data)); setTyping((t) => ({ ...t, [data.user_id]: 0 })); }
          if (data.user_id !== me.id) {
            const muted = bootRef.current?.blocks.some((b) => b.id === data.user_id);
            if (!muted && me.prefs.sound !== false) beep();
            if (!muted && !here && me.prefs.notify !== false) notice(`Nouveau message de ${bootRef.current?.members.find((m) => m.id === data.user_id)?.nickname || 'un membre'}`);
            if (!here) refresh().catch(fail);
          }
        } else if (here && (type === 'message.updated' || type === 'message.deleted' || type.startsWith('reaction.'))) setMessages((l) => (l.some((x) => x.id === data.id) ? merge(l, data) : l));
      };
      ws.onclose = (e) => {
        setConnected(false);
        if (closed) return;
        if (e.code === 4001) { reload(); }
        timer = window.setTimeout(connect, delay); delay = Math.min(delay * 2, 15000);
      };
    };
    refresh().catch(fail);
    connect();
    const tick = window.setInterval(() => setTyping((t) => ({ ...t })), 2000);
    const back = () => flush();
    addEventListener('online', back);
    return () => { closed = true; clearTimeout(timer); clearInterval(tick); removeEventListener('online', back); socket.current?.close(); };
  }, []); // eslint-disable-line

  useEffect(() => { if (stick.current) bottom.current?.scrollIntoView(); }, [messages, pending]);
  const lastSeq = messages.length ? messages[messages.length - 1].seq : 0;
  useEffect(() => {
    if (!roomId || !lastSeq || document.hidden) return;
    api(`/rooms/${roomId}/read`, 'POST', { seq: lastSeq }).then(() => setBoot((b) => b && { ...b, rooms: b.rooms.map((r) => (r.id === roomId ? { ...r, unread: 0 } : r)) })).catch(() => {});
  }, [roomId, lastSeq]);

  if (!boot) return <div className="boot"><img src="/logo.svg" alt="" width="120" height="120" /><p>Connexion au QG…</p></div>;
  const member = (id?: string | null) => boot.members.find((m) => m.id === id);
  const room = boot.rooms.find((r) => r.id === roomId);
  const title = (r?: Room) => (r?.kind === 'dm' ? member(r.peer)?.nickname || 'Ancien membre' : r?.name || '');
  const hidden = new Set(boot.blocks.map((b) => b.id));
  const writing = Object.entries(typing).filter(([u, at]) => Date.now() - at < 4000 && !hidden.has(u)).map(([u]) => member(u)?.nickname).filter(Boolean);
  const dm = async (id: string) => { try { const { roomId: r } = await api(`/dm/${id}`, 'POST', {}); await refresh(); open(r); } catch (e) { fail(e); } };
  async function older() {
    if (!messages.length) return;
    stick.current = false;
    const p = await api(`/rooms/${roomId}/messages?before=${messages[0].seq}`).catch(fail);
    if (p) { setMessages((l) => [...p.messages, ...l]); setMore(p.more); }
  }

  const roomRow = (r: Room) => (
    <button key={r.id} className={'row' + (r.id === roomId ? ' active' : '')} onClick={() => open(r.id)}>
      {r.kind === 'dm' ? <Avatar m={member(r.peer)} online={online.includes(r.peer || '')} size={34} /> : <span className="emoji">{r.emoji}</span>}
      <span className="grow"><b>{title(r)}</b>{r.last && <small>{hidden.has(r.last.userId) ? '…' : r.last.body || '📎 Pièce jointe'}</small>}</span>
      {r.unread > 0 && <span className="badge">{r.unread}</span>}
    </button>
  );
  return (
    <div className={'app' + (view === 'menu' ? ' menu-open' : '')}>
      <aside>
        <div className="brand"><img src="/logo.svg" alt="" width="36" height="36" /><b><span>CRAZY</span> <em>GANG</em></b></div>
        <nav className="scroll">
          <h3>Salons</h3>{boot.rooms.filter((r) => r.kind !== 'dm').map(roomRow)}
          {boot.rooms.some((r) => r.kind === 'dm') && <h3>Messages privés</h3>}{boot.rooms.filter((r) => r.kind === 'dm').map(roomRow)}
          <h3>Membres · {boot.members.length}</h3>
          {boot.members.filter((m) => m.id !== me.id).map((m) => (
            <button key={m.id} className="row" onClick={() => dm(m.id)} aria-label={`Message privé à ${m.nickname}`}>
              <Avatar m={m} online={online.includes(m.id)} size={30} /><span className="grow"><b>{m.nickname}</b>{m.status && <small>{m.status}</small>}</span>
            </button>
          ))}
        </nav>
        <footer>
          <button onClick={() => setView('settings')}>⚙️ Profil</button>
          {me.role !== 'member' && <button onClick={() => setView('admin')}>🛡️ Admin</button>}
          <button onClick={() => setView('install')}>📲 Installer</button>
        </footer>
      </aside>
      <div className="shade" onClick={() => setView('')} />
      <main className="chat">
        <header>
          <button className="burger" onClick={() => setView('menu')} aria-label="Ouvrir le menu">☰{boot.rooms.some((r) => r.id !== roomId && r.unread > 0) && <i />}</button>
          <div className="grow"><h1>{room?.kind !== 'dm' && room?.emoji} {title(room)}</h1><small>{room?.kind === 'dm' ? (online.includes(room.peer || '') ? 'en ligne' : 'hors ligne') : `${boot.members.length} membres · ${online.length} en ligne`}</small></div>
          <button onClick={() => setView('search')} aria-label="Rechercher">🔍</button>
          <button onClick={() => setView('pinned')} aria-label="Messages épinglés">📌</button>
          {room?.kind === 'dm' && room.peer && (
            <select aria-label="Sourdine ou blocage" value={boot.blocks.find((b) => b.id === room.peer)?.kind || ''}
              onChange={(e) => api(`/blocks/${room.peer}`, 'PUT', { kind: e.target.value || null }).then(refresh).catch(fail)}>
              <option value="">Normal</option><option value="mute">Sourdine</option><option value="block">Bloqué</option>
            </select>
          )}
        </header>
        {!connected && <div className="offline" role="status">{navigator.onLine ? 'Reconnexion au serveur…' : 'Hors ligne : ton brouillon est conservé, l’envoi reprendra.'}</div>}
        <div className="feed scroll" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
          {more && <button className="link" onClick={older}>Charger les messages précédents</button>}
          {!messages.length && !pending.length && <p className="muted center">Aucun message. Lance la discussion.</p>}
          {messages.map((m) => (
            <MessageItem key={m.id} m={m} me={me} boot={boot} online={online.includes(m.user_id)} hidden={hidden.has(m.user_id)}
              read={room?.kind === 'dm' && (reads[room.peer || ''] || 0) >= m.seq} isDm={room?.kind === 'dm'} onReply={() => setReply(m)} onDm={() => dm(m.user_id)}
              onChange={(x) => setMessages((l) => merge(l, x))} onError={fail} />
          ))}
          {pending.filter((o) => o.roomId === roomId).map((o) => (
            <div key={o.clientId} className="msg mine pending">
              <div className="bubble"><p>{o.body || (o.sticker ? 'Sticker' : 'Pièce jointe')}</p>
                {o.error ? <p className="error">{o.error} <button className="link" onClick={() => save(queue.current.filter((x) => x.clientId !== o.clientId))}>Retirer</button></p> : <small>🕓 envoi en attente…</small>}
              </div>
            </div>
          ))}
          <div ref={bottom} />
        </div>
        <div className="typing" aria-live="polite">{writing.length ? `${writing.join(', ')} écrit…` : ''}</div>
        {roomId && <Composer key={roomId} roomId={roomId} me={me} boot={boot} reply={reply} cancelReply={() => setReply(null)} onSend={submit} onError={fail}
          onTyping={() => socket.current?.readyState === 1 && socket.current.send(JSON.stringify({ type: 'typing', roomId }))} />}
      </main>
      {toast && <div className="toast" role="alert">{toast}</div>}
      {view === 'settings' && <Settings me={me} reload={() => { reload(); refresh(); }} onClose={() => setView('')} onLogout={onLogout} />}
      {view === 'admin' && <Admin me={me} onClose={() => { setView(''); refresh(); }} />}
      {view === 'install' && <Modal title="Installer CRAZY GANG" onClose={() => setView('')}><InstallGuide /></Modal>}
      {(view === 'search' || view === 'pinned') && <Finder key={view} roomId={roomId} pinned={view === 'pinned'} name={(id) => member(id)?.nickname || '?'} onClose={() => setView('')} />}
    </div>
  );
}

function Finder({ roomId, pinned, name, onClose }: { roomId: string; pinned: boolean; name: (id: string) => string; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<Message[]>([]);
  useEffect(() => {
    if (!pinned && q.trim().length < 2) return setList([]);
    const t = setTimeout(() => api(`/rooms/${roomId}/messages?${pinned ? 'pinned=1' : 'q=' + encodeURIComponent(q.trim())}`).then((p) => setList(p.messages.reverse())).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q, pinned, roomId]);
  return (
    <Modal title={pinned ? 'Messages épinglés' : 'Rechercher dans ce salon'} onClose={onClose}>
      {!pinned && <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Au moins 2 caractères" aria-label="Recherche" />}
      {list.map((m) => <div key={m.id} className="found"><b>{name(m.user_id)}</b> <small>{new Date(m.created_at).toLocaleString('fr')}</small><p>{m.body || '📎'}</p></div>)}
      {!list.length && <p className="muted">Aucun résultat.</p>}
    </Modal>
  );
}
