import { Bell, ChevronLeft, Clock3, Compass, Download, House, Info, MessageCircle, Newspaper, Phone, Search, Shield, UserRound, Video } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api, ApiError, readOfflineQueue, writeOfflineQueue } from './api';
import { Avatar, InstallGuide, Modal } from './ui';
import MessageItem from './MessageItem';
import Composer, { type Outgoing } from './Composer';
import Settings from './Settings';
import Admin from './Admin';
import CommunityCenter from './CommunityCenter';
import MemberProfile from './MemberProfile';
import type { Activity, Boot, Me, Message, Room } from './types';
import { play, unlockSound } from './sound';
import { ATMOSPHERE_LABELS, detectAtmosphere } from './atmosphere';
import type { Atmosphere } from './atmosphere';
import { ExpressionFace } from './ui';
import { ActivityPage, Details, Explore, Home, MessageInfo } from './pages';
import CallOverlay from './CallOverlay';
import type { CallInvite, LiveCall } from './calls';

const merge = (list: Message[], m: Message) => {
  const i = list.findIndex((x) => x.id === m.id);
  if (i < 0) return [...list, m].sort((a, b) => a.seq - b.seq);
  const old = list[i].receipts, next = m.receipts;
  // Les accusés ne reculent jamais, quel que soit l'ordre d'arrivée des réponses.
  const receipts = old && next ? { total: next.total, delivered: Math.max(old.delivered, next.delivered), read: Math.max(old.read, next.read) } : next || old;
  return list.map((x) => (x.id === m.id ? { ...m, receipts } : x));
};
type Section = 'home' | 'messages' | 'explore' | 'activity' | 'community';
const NAV: [Section, typeof House, string][] = [['home', House, 'Accueil'], ['messages', MessageCircle, 'Messages'], ['explore', Compass, 'Explorer'], ['activity', Bell, 'Activités'], ['community', Newspaper, 'Communauté']];
const narrow = () => matchMedia('(max-width:760px)').matches;
type ReactionCelebrationData = {
  key: string; roomId: string; messageId: string; seq: number; actorId: string; emoji: string; preview: string;
};

export default function Chat({ me, reload, onLogout }: { me: Me; reload: () => void; onLogout: () => void }) {
  const [boot, setBoot] = useState<Boot>();
  useEffect(() => { document.title = boot?.groupName || 'CRΛZYメGΛNG'; }, [boot?.groupName]);
  const [roomId, setRoomId] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [more, setMore] = useState(false);
  const [pending, setPending] = useState<Outgoing[]>([]);
  const [queueReady, setQueueReady] = useState(false);
  const queue = useRef<Outgoing[]>([]);
  useEffect(() => {
    let active = true;
    void readOfflineQueue<Outgoing>(me.id).then((stored) => {
      if (!active) return;
      queue.current = stored;
      setPending(stored);
      setQueueReady(true);
    }).catch(() => { if (active) setQueueReady(true); });
    return () => { active = false; };
  }, [me.id]);
  const [online, setOnline] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [section, setSection] = useState<Section>('home');
  const [conversation, setConversation] = useState(false);
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const [unreadActivity, setUnreadActivity] = useState(0);
  const [communityVersion, setCommunityVersion] = useState(0);
  const [profileId, setProfileId] = useState('');
  const [networkOnline, setNetworkOnline] = useState(() => navigator.onLine);
  useEffect(() => { navigator.serviceWorker?.ready.then((registration) => registration.active?.postMessage({ type: 'offline-user', userId: me.id })).catch(() => {}); }, [me.id]);
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [focus, setFocus] = useState('');
  const [fresh, setFresh] = useState<string[]>([]);
  const [seen, setSeen] = useState(0);
  const [view, setView] = useState<'' | 'settings' | 'admin' | 'search' | 'pinned' | 'install' | 'details'>('');
  const [reply, setReply] = useState<Message | null>(null);
  const [toast, setToast] = useState('');
  const [reactionCelebration, setReactionCelebration] = useState<ReactionCelebrationData | null>(null);
  const closeReactionCelebration = useCallback(() => setReactionCelebration(null), []);
  const [incomingCall, setIncomingCall] = useState<CallInvite | null>(null);
  const [activeCall, setActiveCall] = useState<LiveCall | null>(null);
  const activeCallRef = useRef<LiveCall | null>(null);
  activeCallRef.current = activeCall;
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

  const meRef = useRef(me); meRef.current = me;
  const onScreen = useRef(false);
  const loadActivity = useCallback(() => api<{ items: Activity[]; unread: number }>('/notifications').then((n) => { setActivity(n.items); setUnreadActivity(n.unread); }).catch(() => setActivity((a) => a || [])), []);

  /** from : numéro du message à montrer (recherche, activité, notification). */
  const load = useCallback(async (id: string, from?: number) => {
    current.current = id; stick.current = !from;
    setRoomId(id); setMessages([]); setReply(null); setTyping({}); setFocus(''); setLoading(true); setLoadError('');
    try {
      const p = await api(`/rooms/${id}/messages${from ? `?from=${from}` : ''}`);
      if (current.current !== id) return;
      setMessages(p.messages); setMore(p.more);
      const target = from && p.messages.find((m: Message) => m.seq === from);
      if (target) { setFocus(target.id); requestAnimationFrame(() => document.getElementById(`m-${target.id}`)?.scrollIntoView({ block: 'center' })); }
    } catch (e) { setLoadError((e as Error).message); fail(e); }
    finally { if (current.current === id) setLoading(false); }
  }, [fail]);
  const open = useCallback((id: string, from?: number) => {
    setSection('messages'); setConversation(true); setView('');
    if (id !== current.current || from) void load(id, from);
  }, [load]);

  const refresh = useCallback(async () => {
    const b = await api<Boot>('/bootstrap');
    bootRef.current = b; setBoot(b); setOnline(b.online);
    if (!b.rooms.some((r) => r.id === current.current)) void load(b.rooms[0].id);
  }, [load]);

  // File d'envoi : conservée localement, identifiant client unique, donc aucun doublon à la reprise.
  const save = (next: Outgoing[]) => { queue.current = next; setPending(next); return writeOfflineQueue(me.id, next); };
  const flushing = useRef(false);
  const flush = useCallback(async () => {
    if (!queueReady || flushing.current) return;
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
  }, [notice, queueReady]); // eslint-disable-line
  const submit = (o: Outgoing) => {
    if (!queueReady) { notice('Préparation du stockage local… réessaie dans un instant.'); return; }
    stick.current = true;
    const next = [...queue.current, o];
    setReply(null);
    void save(next).then(() => flush()).catch(() => notice('Le message n’a pas pu être conservé sur cet appareil. Réessaie.'));
  };
  useEffect(() => { if (queueReady && connected && networkOnline) void flush(); }, [queueReady, connected, networkOnline, flush]);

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
        else if (type === 'call.incoming') {
          if (data.callerId !== meRef.current.id && !activeCallRef.current) setIncomingCall(data);
        } else if (type === 'call.declined') {
          notice(`${data.nickname || 'Un membre'} a refusé l’appel.`);
        } else if (type === 'call.ended') {
          setIncomingCall((c) => c?.callId === data.callId ? null : c);
          setActiveCall((c) => c?.callId === data.callId ? null : c);
        }
        else if (type === 'community.updated') setCommunityVersion((v) => v + 1);
        else if (type === 'community.published' || type === 'community.reminder') {
          setCommunityVersion((v) => v + 1);
          const prefs = meRef.current.prefs;
          const targetRoom = data.roomId ? bootRef.current?.rooms.find((r) => r.id === data.roomId) : undefined;
          const muted = targetRoom?.level === 'none';
          if (prefs.notify !== false && !prefs.dnd && !muted) notice(data.text || 'Nouvelle activité dans CRAZY GANG.');
        }
        else if (type === 'room.updated') refresh().catch(fail);
        else if (type === 'permission.updated') { reload(); refresh().catch(fail); }
        else if (type === 'member.typing') { if (data.roomId === current.current) setTyping((t) => ({ ...t, [data.userId]: Date.now() })); }
        else if (type === 'reaction.added') {
          if (here) setMessages((l) => (l.some((x) => x.id === data.id) ? merge(l, data) : l));
          if (data.actorId && data.reactionEmoji) setReactionCelebration({
            key: `${data.id}:${data.actorId}:${data.reactionEmoji}:${Date.now()}`,
            roomId: data.room_id, messageId: data.id, seq: data.seq,
            actorId: data.actorId, emoji: data.reactionEmoji, preview: (data.body || '').slice(0, 96),
          });
        } else if (type === 'message.receipts') {
          if (data.roomId === current.current) setMessages((l) => l.map((m) => { const r = data.items.find((x: any) => x.id === m.id); return r ? merge([m], { ...m, receipts: r })[0] : m; }));
        } else if (type === 'notification.changed') void loadActivity();
        else if (type === 'notification.new') { void loadActivity(); if (data.kind === 'reaction') play('activity', meRef.current.prefs); }
        else if (type === 'message.created') {
          const mine = data.user_id === me.id, visible = here && onScreen.current && !document.hidden;
          if (here) { setMessages((l) => merge(l, data)); setTyping((t) => ({ ...t, [data.user_id]: 0 })); setFresh((f) => [...f.slice(-30), data.id]); }
          setBoot((b) => b && { ...b, rooms: b.rooms.map((r) => (r.id !== data.room_id ? r : { ...r, unread: r.unread + (mine || visible ? 0 : 1), last: { body: data.body.slice(0, 60), at: data.created_at, userId: data.user_id } })) });
          const room = bootRef.current?.rooms.find((r) => r.id === data.room_id);
          if (!room) refresh().catch(fail);
          if (mine) return;
          ws.send(JSON.stringify({ type: 'delivered', roomId: data.room_id }));
          const p = meRef.current.prefs;
          const bodyFolded = data.body.normalize('NFKC').toLocaleLowerCase('fr');
          const ownMention = '@' + meRef.current.nickname.normalize('NFKC').toLocaleLowerCase('fr');
          const forMe = data.quote?.userId === me.id || bodyFolded.includes(ownMention);
          const level = room?.level || 'all';
          const priority = !!room && room.kind !== 'dm' && p.priorityGroupNotifications === true;
          if (bootRef.current?.blocks.some((b) => b.id === data.user_id)) return;
          if (!priority && (level === 'none' || (level === 'mentions' && !forMe))) return;
          if (!visible || p.soundOpenRoom) play(forMe ? 'mention' : room?.kind === 'dm' ? 'dm' : 'room', p, priority);
          if (!visible && p.notify !== false && (!p.dnd || priority)) notice(`Nouveau message de ${bootRef.current?.members.find((m) => m.id === data.user_id)?.nickname || 'un membre'}`);
        } else if (here && (type === 'message.updated' || type === 'message.deleted' || type.startsWith('reaction.'))) setMessages((l) => (l.some((x) => x.id === data.id) ? merge(l, data) : l));
      };
      ws.onclose = (e) => {
        setConnected(false);
        if (closed) return;
        if (e.code === 4001) { reload(); }
        timer = window.setTimeout(connect, delay); delay = Math.min(delay * 2, 15000);
      };
    };
    const link = new URLSearchParams(location.search);
    const fromPush = (e: MessageEvent) => { if (e.data?.type === 'open' && e.data.roomId) open(e.data.roomId); };
    navigator.serviceWorker?.addEventListener('message', fromPush);
    refresh().then(() => { const r = link.get('room'); if (r && bootRef.current?.rooms.some((x) => x.id === r)) { history.replaceState(null, '', '/'); open(r); } }).catch(fail);
    loadActivity();
    connect();
    addEventListener('pointerdown', unlockSound);
    const updateNetwork = () => setNetworkOnline(navigator.onLine);
    addEventListener('online', updateNetwork); addEventListener('offline', updateNetwork);
    const look = () => setSeen((n) => n + 1);
    document.addEventListener('visibilitychange', look);
    const tick = window.setInterval(() => setTyping((t) => ({ ...t })), 2000);
    const back = () => flush();
    addEventListener('online', back);
    return () => { navigator.serviceWorker?.removeEventListener('message', fromPush); removeEventListener('pointerdown', unlockSound); removeEventListener('online', updateNetwork); removeEventListener('offline', updateNetwork); document.removeEventListener('visibilitychange', look); closed = true; clearTimeout(timer); clearInterval(tick); removeEventListener('online', back); socket.current?.close(); };
  }, []); // eslint-disable-line

  useEffect(() => { if (stick.current) bottom.current?.scrollIntoView({ block: 'end' }); }, [messages, pending, conversation, section]);
  const lastSeq = messages.length ? messages[messages.length - 1].seq : 0;
  // « Lu » seulement si la conversation est réellement affichée : bonne page, au premier plan, en bas, sans fenêtre par-dessus.
  onScreen.current = section === 'messages' && (conversation || !narrow()) && !view && !info && stick.current;
  useEffect(() => {
    if (!roomId || !lastSeq || !onScreen.current || document.hidden || messages.at(-1)?.room_id !== roomId) return;
    api(`/rooms/${roomId}/read`, 'POST', { seq: lastSeq }).then(() => setBoot((b) => b && { ...b, rooms: b.rooms.map((r) => (r.id === roomId ? { ...r, unread: 0 } : r)) })).catch(() => {});
  }, [roomId, lastSeq, section, conversation, view, info, seen]); // eslint-disable-line

  if (!boot) return <div className="boot"><img src="/logo.svg" alt="" width="120" height="120" /><p>Connexion au QG…</p></div>;
  const member = (id?: string | null) => boot.members.find((m) => m.id === id);
  const room = boot.rooms.find((r) => r.id === roomId);
  const title = (r?: Room): string => (r?.kind === 'dm' ? member(r.peer)?.nickname || 'Ancien membre' : r?.name || '');
  const hidden = new Set(boot.blocks.map((b) => b.id));
  const writing = Object.entries(typing).filter(([u, at]) => Date.now() - at < 4000 && !hidden.has(u)).map(([u]) => member(u)?.nickname).filter(Boolean);
  const dm = async (id: string) => { try { const { roomId: r } = await api(`/dm/${id}`, 'POST', {}); await refresh(); open(r); } catch (e) { fail(e); } };
  async function older() {
    if (!messages.length) return;
    stick.current = false;
    const p = await api(`/rooms/${roomId}/messages?before=${messages[0].seq}`).catch(fail);
    if (p) { setMessages((l) => [...p.messages, ...l]); setMore(p.more); }
  }

  const roomRow = (r: Room, nested = false) => (
    <button key={r.id} className={'row' + (r.id === roomId ? ' active' : '') + (nested ? ' room-child' : '')} onClick={() => open(r.id)}>
      {r.kind === 'dm' ? <Avatar m={member(r.peer)} online={online.includes(r.peer || '')} size={34} /> : <span className="emoji">{r.emoji}</span>}
      <span className="grow"><b>{title(r)}</b>{r.last && <small>{hidden.has(r.last.userId) ? '…' : r.last.body || '📎 Pièce jointe'}</small>}</span>
      {r.unread > 0 && <span className="badge">{r.unread}</span>}
    </button>
  );
  const publicRooms = boot.rooms.filter((r) => r.kind !== 'dm');
  const orderedRooms = publicRooms.filter((r) => !r.parentId).flatMap((parent) => [parent, ...publicRooms.filter((child) => child.parentId === parent.id)]);
  const activeBackgroundId = room?.backgroundId || boot.appearance?.globalBackgroundId || null;
  const activeBackgroundPosition = room?.backgroundId ? room.backgroundPosition || 'center' : boot.appearance?.globalBackgroundPosition || 'center';
  const activeBackgroundSize = room?.backgroundId ? room.backgroundSize || 'cover' : boot.appearance?.globalBackgroundSize || 'cover';
  const unreadTotal = boot.rooms.reduce((n, r) => n + r.unread, 0);
  const atmosphere = useMemo<Atmosphere>(() => detectAtmosphere(messages), [messages]);
  const peers = room?.kind === 'dm' ? boot.members.filter((m) => m.id === me.id || m.id === room.peer) : boot.members;
  const infoMessage = messages.find((m) => m.id === info);
  const startCall = async (kind: 'audio' | 'video') => {
    if (!roomId || activeCallRef.current) return;
    try { const call = await api<LiveCall>(`/rooms/${roomId}/calls`, 'POST', { kind }); setIncomingCall(null); setActiveCall(call); }
    catch (e) { fail(e); }
  };
  const declineCall = async () => {
    if (!incomingCall) return;
    const callId = incomingCall.callId;
    setIncomingCall(null);
    try { await api(`/calls/${callId}/decline`, 'POST', {}); } catch (e) { fail(e); }
  };
  const acceptCall = async () => {
    if (!incomingCall || activeCallRef.current) return;
    try {
      const live = await api<LiveCall>(`/calls/${incomingCall.callId}/token`, 'POST', {});
      setActiveCall({ ...incomingCall, ...live }); setIncomingCall(null);
    } catch (e) { setIncomingCall(null); fail(e); }
  };
  const finishCall = async (call: LiveCall) => {
    setActiveCall(null);
    const isDm = bootRef.current?.rooms.find((r) => r.id === call.roomId)?.kind === 'dm';
    if (call.initiator || isDm) {
      try { await api(`/calls/${call.callId}/end`, 'POST', {}); } catch (e) { fail(e); }
    }
  };
  const go = (s: Section) => { setSection(s); setView(''); if (s === 'messages') setConversation(false); if (s === 'activity' || s === 'home') loadActivity(); };
  const badge = (s: Section) => { const n = s === 'messages' ? unreadTotal : s === 'activity' ? unreadActivity : 0; return n > 0 && <span key={n} className="badge">{n > 99 ? '99+' : n}</span>; };
  return (
    <div className={'app' + (section === 'messages' && conversation ? ' talking' : '')} style={boot.appearance?.globalBackgroundId ? { backgroundImage: `linear-gradient(145deg,rgba(7,11,18,.78),rgba(7,11,18,.84)),url('/api/files/${boot.appearance.globalBackgroundId}')`, backgroundPosition: boot.appearance?.globalBackgroundPosition || 'center', backgroundSize: boot.appearance?.globalBackgroundSize || 'cover', backgroundAttachment: 'fixed' } : undefined}>
      <nav className="rail" aria-label="Navigation principale">
        <img className="logo" src="/logo.svg" alt={boot.groupName} width="42" height="42" />
        {NAV.map(([k, Icon, label]) => <button key={k} className={section === k ? 'on' : ''} aria-current={section === k ? 'page' : undefined} onClick={() => go(k)}><span className="ico" aria-hidden="true"><Icon /></span><small>{label}</small>{badge(k)}</button>)}
        <button className="push" onClick={() => setView('settings')}><span className="ico" aria-hidden="true"><UserRound /></span><small>Profil</small></button>
        {me.role !== 'member' && <button className="extra" onClick={() => setView('admin')}><span className="ico" aria-hidden="true"><Shield /></span><small>Admin</small></button>}
        <button className="extra" onClick={() => setView('install')}><span className="ico" aria-hidden="true"><Download /></span><small>Installer</small></button>
      </nav>
      {(!connected || !networkOnline) && section !== 'messages' && <div className="offline top" role="status">{networkOnline ? 'Reconnexion au serveur…' : 'Hors ligne'}</div>}
      {section === 'home' && <Home me={me} boot={boot} online={online} activity={activity || []} title={title} open={open} go={go} invite={() => setView('admin')} dm={dm} onProfile={setProfileId} />}
      {section === 'activity' && <ActivityPage items={activity} unread={unreadActivity} boot={boot} title={title} open={open} />}
      {section === 'explore' && <Explore me={me} boot={boot} online={online} title={title} open={open} dm={dm} onProfile={setProfileId} />}
      {section === 'community' && <CommunityCenter key={communityVersion} me={me} rooms={boot.rooms} refreshKey={communityVersion} />}
      {section === 'messages' && <>
        <aside className="list">
          <div className="pagehead"><h1>Messages</h1>{(me.role !== 'member') && <button className="mobile-only" onClick={() => setView('admin')} aria-label="Admin"><Shield /></button>}</div>
          <div className="scroll">
            <h3>Salons</h3>{orderedRooms.map((r) => roomRow(r, !!r.parentId))}
            <h3>Messages privés</h3>{boot.rooms.filter((r) => r.kind === 'dm').map((r) => roomRow(r))}
            {!boot.rooms.some((r) => r.kind === 'dm') && <p className="empty">Choisis un membre dans Explorer pour lui écrire.</p>}
          </div>
        </aside>
        <main className="chat">
          <header>
            <button className="back" onClick={() => setConversation(false)} aria-label="Retour aux conversations"><ChevronLeft />{unreadTotal > 0 && <i />}</button>
            <div className="grow"><h1>{room?.kind !== 'dm' && room?.emoji} {title(room)}</h1><small>{room?.kind === 'dm' ? (online.includes(room.peer || '') ? 'en ligne' : 'hors ligne') : `${boot.members.length} membres · ${online.length} en ligne`}</small></div>
            <button onClick={() => void startCall('audio')} aria-label="Appel audio" disabled={!connected}><Phone /></button>
            <button onClick={() => void startCall('video')} aria-label="Appel vidéo" disabled={!connected}><Video /></button>
            <button onClick={() => setView('search')} aria-label="Rechercher"><Search /></button>
            <button onClick={() => setView('details')} aria-label="Détails de la conversation"><Info /></button>
            {room?.kind === 'dm' && room.peer && (
              <select aria-label="Sourdine ou blocage" value={boot.blocks.find((b) => b.id === room.peer)?.kind || ''}
                onChange={(e) => api(`/blocks/${room.peer}`, 'PUT', { kind: e.target.value || null }).then(refresh).catch(fail)}>
                <option value="">Normal</option><option value="mute">Sourdine</option><option value="block">Bloqué</option>
              </select>
            )}
          </header>
        {room && <div className="chat-atmosphere" role="status" aria-label={`Ambiance du salon : ${ATMOSPHERE_LABELS[atmosphere]}`}>
          <ExpressionFace expression={atmosphere} size={27} />
          <span><b>Ambiance du salon</b><small>{ATMOSPHERE_LABELS[atmosphere]}</small></span>
        </div>}
        {(!connected || !networkOnline) && <div className="offline" role="status">{networkOnline ? 'Reconnexion au serveur…' : 'Hors ligne : le contenu chargé reste consultable et ton brouillon sera envoyé au retour du réseau.'}</div>}
        <div className="feed scroll" style={activeBackgroundId ? { backgroundImage: `linear-gradient(rgba(8,12,20,.70),rgba(8,12,20,.76)),url('/api/files/${activeBackgroundId}')`, backgroundSize: activeBackgroundSize, backgroundPosition: activeBackgroundPosition } : undefined} onScroll={(e) => { const el = e.currentTarget; const at = el.scrollHeight - el.scrollTop - el.clientHeight < 80; if (at !== stick.current) { stick.current = at; if (at) setSeen((n) => n + 1); } }}>
          {more && <button className="link" onClick={older}>Charger les messages précédents</button>}
          {loading && <div className="skeleton" aria-label="Chargement des messages"><i /><i /><i /></div>}
          {loadError && <p className="empty">{loadError} <button className="link" onClick={() => load(roomId)}>Réessayer</button></p>}
          {!loading && !loadError && !messages.length && !pending.length && <p className="empty">Aucun message. Lance la discussion.</p>}
          {messages.map((m) => (
            <MessageItem key={m.id} m={m} me={me} boot={boot} online={online.includes(m.user_id)} hidden={hidden.has(m.user_id)} atmosphere={atmosphere}
              fresh={fresh.includes(m.id)} focused={focus === m.id} onInfo={() => setInfo(m.id)} isDm={room?.kind === 'dm'} onReply={() => setReply(m)} onDm={() => dm(m.user_id)} onProfile={() => setProfileId(m.user_id)}
              onChange={(x) => setMessages((l) => merge(l, x))} onError={fail} />
          ))}
          {pending.filter((o) => o.roomId === roomId && !messages.some((m) => m.client_id === o.clientId)).map((o) => (
            <div key={o.clientId} className="msg mine pending">
              <div className="bubble"><p>{o.body || (o.sticker ? 'Sticker' : 'Pièce jointe')}</p>
                {o.error ? <p className="error">{o.error} <button className="link" onClick={() => save(queue.current.filter((x) => x.clientId !== o.clientId))}>Retirer</button></p> : <small><Clock3 /> envoi en attente…</small>}
              </div>
            </div>
          ))}
          <div ref={bottom} />
        </div>
        <div className="typing" role="status" aria-live="polite" aria-atomic="true">
          {writing.length ? (
            <span className="typing-indicator">
              <span>{writing.length === 1 ? `${writing[0]} est en train d’écrire` : `${writing.join(', ')} écrivent`}</span>
              <span className="dots" aria-hidden="true"><i /><i /><i /></span>
            </span>
          ) : null}
        </div>
        {roomId && <Composer key={roomId} roomId={roomId} me={me} boot={boot} reply={reply} cancelReply={() => setReply(null)} onSend={submit} onError={fail}
          onTyping={() => socket.current?.readyState === 1 && socket.current.send(JSON.stringify({ type: 'typing', roomId }))} />}
        </main>
      </>}
      {toast && <div className="toast" role="alert">{toast}</div>}
      {reactionCelebration && boot && (
        <ReactionCelebration key={reactionCelebration.key} event={reactionCelebration} meId={me.id}
          actorName={boot.members.find((m) => m.id === reactionCelebration.actorId)?.nickname || 'Un membre'}
          onClose={closeReactionCelebration}
 />
      )}
      {incomingCall && !activeCall && <div className="cg-incoming-backdrop">
        <section className="panel cg-incoming" role="dialog" aria-modal="true" aria-label="Appel entrant">
          <h2>Appel {incomingCall.kind === 'video' ? 'vidéo' : 'audio'} entrant</h2>
          <p>{incomingCall.callerName || 'Un membre'} t’appelle.</p>
          <div className="cg-call-actions">
            <button className="danger" onClick={() => void declineCall()}>Refuser</button>
            <button className="primary" onClick={() => void acceptCall()}>Décrocher</button>
          </div>
        </section>
      </div>}
      {activeCall && <CallOverlay call={activeCall} onEnd={() => void finishCall(activeCall)} />}
      {view === 'settings' && <Settings me={me} reload={() => { reload(); refresh(); }} onClose={() => setView('')} onLogout={onLogout} onInstall={() => setView('install')} />}
      {view === 'admin' && <Admin me={me} onClose={() => { setView(''); refresh(); }} />}
      {profileId && <MemberProfile memberId={profileId} onClose={() => setProfileId('')} onMessage={() => { const id = profileId; setProfileId(''); void dm(id); }} />}
      {view === 'install' && <Modal title="Installer CRAZY GANG" onClose={() => setView('')}><InstallGuide /></Modal>}
      {view === 'details' && room && <Details room={room} name={title(room)} members={peers} online={online} onClose={() => setView('')} open={open} onPinned={() => setView('pinned')}
        onLevel={(level) => api(`/rooms/${room.id}/prefs`, 'PUT', { level }).then(refresh).catch(fail)} />}
      {infoMessage && <MessageInfo m={infoMessage} members={boot.members} onClose={() => setInfo('')} />}
      {(view === 'search' || view === 'pinned') && <Finder key={view} roomId={roomId} pinned={view === 'pinned'} name={(id) => member(id)?.nickname || '?'} onClose={() => setView('')} onOpen={(seq) => open(roomId, seq)} />}
    </div>
  );
}

function Finder({ roomId, pinned, name, onClose, onOpen }: { roomId: string; pinned: boolean; name: (id: string) => string; onClose: () => void; onOpen: (seq: number) => void }) {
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
      {list.map((m) => <button key={m.id} className="card" onClick={() => onOpen(m.seq)}><span className="grow"><b>{name(m.user_id)}</b> <small>{new Date(m.created_at).toLocaleString('fr')}</small><span className="preview">{m.body || 'Pièce jointe'}</span></span></button>)}
      {!list.length && <p className="muted">Aucun résultat.</p>}
    </Modal>
  );
}

function ReactionCelebration({ event, meId, actorName, onClose }: {
  event: ReactionCelebrationData; meId: string; actorName: string; onClose: () => void;
}) {
  const mine = event.actorId === meId;
  const [origin, setOrigin] = useState(() => ({
    x: typeof window === 'undefined' ? 180 : window.innerWidth / 2,
    y: typeof window === 'undefined' ? 300 : window.innerHeight / 2,
  }));

  useEffect(() => {
    const message = document.getElementById(`m-${event.messageId}`);
    const rect = message?.getBoundingClientRect();
    setOrigin(rect
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : { x: window.innerWidth / 2, y: window.innerHeight / 2 });
    const timer = window.setTimeout(onClose, 2350);
    return () => window.clearTimeout(timer);
  }, [event.key, event.messageId, onClose]);

  const width = typeof window === 'undefined' ? 390 : window.innerWidth;
  const height = typeof window === 'undefined' ? 844 : window.innerHeight;
  const particles = Array.from({ length: 24 }, (_, index) => {
    const column = index % 6, row = Math.floor(index / 6);
    const targetX = width * ((column + 0.5) / 6);
    const targetY = height * ((row + 0.5) / 4);
    const style = {
      left: `${origin.x}px`,
      top: `${origin.y}px`,
      '--dx': `${targetX - origin.x}px`,
      '--dy': `${targetY - origin.y}px`,
      '--delay': `${(index % 6) * 22}ms`,
      '--size': `${15 + (index % 4) * 3}px`,
      '--rotation': `${(index % 2 ? 1 : -1) * (12 + (index % 5) * 9)}deg`,
    } as CSSProperties;
    return <i key={index} style={style}>{event.emoji}</i>;
  });

  return (
    <div className="reaction-celebration" role="status" aria-live="polite"
      aria-label={mine ? 'Tu as réagi' : actorName + ' a réagi'}>
      <div className="reaction-celebration-particles" aria-hidden="true">{particles}</div>
      <div className="reaction-celebration-attribution">
        <b>{mine ? 'TU AS RÉAGI' : actorName.toLocaleUpperCase('fr') + ' A RÉAGI'}</b>
        <span aria-hidden="true">{event.emoji}</span>
      </div>
    </div>
  );
}
