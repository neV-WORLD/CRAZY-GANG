import { Check, Download, Ellipsis, Flag, Info, Pencil, Pin, Plus, Reply, Trash2, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { api } from './api';
import { Avatar, size } from './ui';
import { REACTIONS } from '../../server/shared';
import type { Attachment, Boot, Me, Message, Member } from './types';

const EmojiPicker = lazy(() => import('./EmojiPicker'));

function escapeMention(value: string) {
  const special = new Set(['\\', '.', '^', '$', '*', '+', '?', '(', ')', '[', ']', '{', '}', '|']);
  return Array.from(value).map((character) => special.has(character) ? String.fromCharCode(92) + character : character).join('');
}
function rich(text: string, nick: string, members: Member[]): ReactNode[] {
  const names = [...new Set(members.map((m) => m.nickname))].sort((a, b) => b.length - a.length);
  const source = names.map(escapeMention).join('|');
  const mention = source ? new RegExp('(^|[\\s([{])@(' + source + ')(?=$|[^\\p{L}\\p{N}_])', 'giu') : null;
  const parts = text.split(/(https?:\/\/[^\s<]+)/giu);
  return parts.flatMap<ReactNode>((part, partIndex): ReactNode[] => {
    if (/^https?:\/\//i.test(part)) return [<a key={'url-' + partIndex} href={part} target="_blank" rel="noopener noreferrer">{part}</a>];
    if (!mention) return [part];
    const nodes: ReactNode[] = [];
    mention.lastIndex = 0;
    let cursor = 0, match: RegExpExecArray | null;
    while ((match = mention.exec(part))) {
      nodes.push(part.slice(cursor, match.index), match[1]);
      const name = match[2];
      const self = name.normalize('NFKC').toLocaleLowerCase('fr') === nick.normalize('NFKC').toLocaleLowerCase('fr');
      nodes.push(<mark key={'mention-' + partIndex + '-' + match.index} className={self ? 'me' : 'member-mention'}>@{name}</mark>);
      cursor = match.index + match[0].length;
    }
    nodes.push(part.slice(cursor));
    return nodes;
  });
}
function File({ a, saver }: { a: Attachment; saver: boolean }) {
  const [show, setShow] = useState(!saver);
  const url = `/api/files/${a.id}`;
  const dl = <a className="dl" href={url + '?download=1'}><Download /> {a.filename} <small>({size(a.size)})</small></a>;
  if (a.category === 'document') return dl;
  if (!show) return <button onClick={() => setShow(true)}>Afficher {a.filename} ({size(a.size)})</button>;
  return (
    <figure>
      {a.category === 'image' || a.category === 'gif' ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={a.filename} loading="lazy" /></a>
        : a.category === 'video' ? <video src={url} controls preload="metadata" playsInline />
        : <audio src={url} controls preload="none" />}
      {dl}
    </figure>
  );
}

function Status({ m, isDm, onInfo }: { m: Message; isDm: boolean; onInfo: () => void }) {
  const r = m.receipts;
  const all = (n: number) => !!r && r.total > 0 && n >= r.total;
  const state = all(r?.read ?? 0) ? 'read' : all(r?.delivered ?? 0) ? 'delivered' : 'sent';
  const text = state === 'read' ? '✓✓ lu' : !isDm && r && r.read > 0 ? `✓✓ lu par ${r.read}/${r.total}` : state === 'delivered' ? '✓✓ reçu' : '✓ envoyé';
  const label = text.replace(/[✓ ]/g, '');
  return (
    <button className={'status ' + state} onClick={onInfo} aria-label={`${text} — infos du message`} title={text}>
      <span className="status-checks" aria-hidden="true" key={state}>
        <i><Check /></i>{state !== 'sent' && <i><Check /></i>}
      </span>
      <span className="status-label">{label}</span>
    </button>
  );
}
type Props = {
  m: Message; me: Me; boot: Boot; online: boolean; hidden: boolean; isDm: boolean; fresh: boolean; focused: boolean; atmosphere: string; onInfo: () => void;
  onReply: () => void; onDm: () => void; onProfile: () => void; onChange: (m: Message) => void; onError: (e: unknown) => void;
};
type MessageGesture = { pointerId: number; startX: number; startY: number; moved: boolean; held: boolean; timer: number };

export default function MessageItem({ m, me, boot, online, hidden, isDm, fresh, focused, atmosphere, onInfo, onReply, onDm, onProfile, onChange, onError }: Props) {
  const [menu, setMenu] = useState(false);
  const [all, setAll] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const [quickReactions, setQuickReactions] = useState(false);
  const [swipeX, setSwipeX] = useState(0);
  const gesture = useRef<MessageGesture | null>(null);
  const who = boot.members.find((x) => x.id === m.user_id);
  const mine = m.user_id === me.id;
  const can = me.permissions;

  useEffect(() => () => {
    if (gesture.current) window.clearTimeout(gesture.current.timer);
  }, []);

  const pointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target;
    if (!(target instanceof Element) || !target.closest('.bubble') ||
        target.closest('button, a, input, textarea, select, video, audio, [contenteditable="true"]')) return;
    const g: MessageGesture = {
      pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
      moved: false, held: false, timer: 0,
    };
    gesture.current = g;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* événements synthétiques de test */ }
    g.timer = window.setTimeout(() => {
      if (gesture.current !== g || g.moved) return;
      g.held = true;
      setSwipeX(0);
      if (can.react) { setMenu(false); setQuickReactions(true); }
    }, 480);
  };

  const pointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId || g.held) return;
    const dx = e.clientX - g.startX, dy = e.clientY - g.startY;
    if (!g.moved && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      g.moved = true;
      window.clearTimeout(g.timer);
    }
    if (g.moved && dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.2) setSwipeX(Math.min(dx, 92));
    else if (g.moved) setSwipeX(0);
  };

  const pointerEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    window.clearTimeout(g.timer);
    const dx = e.clientX - g.startX, dy = e.clientY - g.startY;
    const shouldReply = !g.held && dx >= 72 && Math.abs(dy) < dx * 0.8;
    gesture.current = null;
    setSwipeX(0);
    if (shouldReply) { setQuickReactions(false); onReply(); }
  };

  const pointerCancel = (e: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    window.clearTimeout(g.timer);
    gesture.current = null;
    setSwipeX(0);
  };

  const act = (p: Promise<Message | unknown>, apply = true) => p.then((x) => {
    if (apply) onChange(x as Message);
    setMenu(false);
    setQuickReactions(false);
    setAll(false);
  }).catch(onError);
  const react = (emoji: string) => act(api(`/messages/${m.id}/reactions`, 'POST', { emoji }));

  if (hidden && !reveal) return <div className="msg"><button className="link" onClick={() => setReveal(true)}>Message d’un membre en sourdine — afficher</button></div>;
  return (
    <article
      id={`m-${m.id}`}
      className={'msg' + (mine ? ' mine' : '') + (fresh ? ' fresh' : '') + (focused ? ' focused' : '')}
      style={swipeX ? { transform: `translate3d(${swipeX}px,0,0)`, transition: 'none' } : undefined}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerEnd}
      onPointerCancel={pointerCancel}
      onContextMenu={(e) => { if ((e.target as HTMLElement).closest('.bubble')) e.preventDefault(); }}
    >
      <button className="plain" onClick={onProfile} aria-label={`Voir le profil de ${who?.nickname || 'ce membre'}`}><Avatar m={who} expression={m.expression} atmosphere={atmosphere} online={online} /></button>
      <div className="bubble">
        {swipeX > 28 && <span className="reply-swipe-hint" aria-hidden="true">↩ Répondre</span>}
        {quickReactions && can.react && !m.deleted_at && (
          <div className="quick-reactions" role="group" aria-label="Réactions rapides">
            <span className="quick-reactions-label">RÉAGIR</span>
            {REACTIONS.map((e) => (
              <button key={e} type="button" title={e} onClick={() => react(e)} aria-label={`Réagir ${e}`}>{e}</button>
            ))}
            <button className="quick-reaction-more" type="button" onClick={() => setAll((v) => !v)} aria-label="Plus de réactions" aria-expanded={all}>＋</button>
            <button className="quick-reaction-close" type="button" onClick={() => { setQuickReactions(false); setAll(false); }} aria-label="Fermer les réactions"><X /></button>
            {all && <div className="quick-reaction-picker"><Suspense fallback={<p className="muted">Chargement…</p>}><EmojiPicker onPick={(e) => { setAll(false); react(e); }} /></Suspense></div>}
          </div>
        )}
        <header><button type="button" className="msg-author" onClick={onProfile} style={{ color: who?.color }}>{who?.nickname || 'Ancien membre'}</button>
          <time>{new Date(m.created_at).toLocaleString('fr', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</time>
          {m.pinned_at && <span title="Épinglé">📌</span>}
          {!m.deleted_at && <button className="more" onClick={() => setMenu(!menu)} aria-label="Actions du message" aria-expanded={menu}>⋯</button>}
        </header>
        {m.quote && <blockquote><b>{boot.members.find((x) => x.id === m.quote!.userId)?.nickname}</b> {m.quote.body ?? 'message supprimé'}</blockquote>}
        {m.deleted_at ? <p className="muted"><i>Message supprimé</i></p> : edit !== null ? (
          <form onSubmit={(e) => { e.preventDefault(); act(api(`/messages/${m.id}`, 'PATCH', { body: edit })).then(() => setEdit(null)); }}>
            <textarea value={edit} onChange={(e) => setEdit(e.target.value)} aria-label="Modifier le message" />
            <button className="primary">Enregistrer</button> <button type="button" onClick={() => setEdit(null)}>Annuler</button>
          </form>
        ) : m.body && <p>{rich(m.body, me.nickname, boot.members)}</p>}
        {m.sticker && <img className="sticker" alt="Sticker" src={boot.stickers.some((s) => s.id === m.sticker) ? `/api/files/${m.sticker}` : `/stickers/${m.sticker}.svg`} />}
        {m.attachments.map((a) => <File key={a.id} a={a} saver={!!me.prefs.dataSaver} />)}
        {m.reactions.length > 0 && <div className="reactions">
          {m.reactions.map((r) => (
            <span key={r.emoji} className={'chip' + (r.users.includes(me.id) ? ' on' : '')}
              title={r.users.includes(me.id) ? 'Tu as réagi' : r.users.map((id) => boot.members.find((member) => member.id === id)?.nickname || 'Membre').join(', ')}>
              <button onClick={() => react(r.emoji)} disabled={!can.react} aria-label={`Ajouter ${r.emoji}`} aria-pressed={r.users.includes(me.id)}>{r.emoji} {r.count}</button>
              {r.users.includes(me.id) && <button onClick={() => act(api(`/messages/${m.id}/reactions?emoji=${encodeURIComponent(r.emoji)}`, 'DELETE'))} aria-label={`Retirer ${r.emoji}`}>−</button>}
            </span>
          ))}
        </div>}
        <footer>{m.edited_at && !m.deleted_at && <small>modifié</small>}{mine && !m.deleted_at && <Status m={m} isDm={isDm} onInfo={onInfo} />}</footer>
        {menu && !m.deleted_at && (
          <div className="actions" role="group" aria-label="Menu du message">
            {can.react && <div>{REACTIONS.map((e) => <button key={e} onClick={() => react(e)} aria-label={`Réagir ${e}`}>{e}</button>)}<button onClick={() => setAll(!all)} aria-label="Tous les emojis" aria-expanded={all}><Plus /></button></div>}
            {can.react && all && <Suspense fallback={<p className="muted">Chargement…</p>}><EmojiPicker onPick={(e) => { setAll(false); react(e); }} /></Suspense>}
            <button onClick={() => { onReply(); setMenu(false); }}><Reply /> Répondre</button>
            {mine && <button onClick={() => { onInfo(); setMenu(false); }}><Info /> Infos</button>}
            {mine && can.edit_own && m.body && <button onClick={() => { setEdit(m.body); setMenu(false); }}><Pencil /> Modifier</button>}
            {(mine ? can.delete_own : can.delete_any) && <button onClick={() => confirm('Supprimer ce message ?') && act(api(`/messages/${m.id}`, 'DELETE'))}><Trash2 /> Supprimer</button>}
            {can.pin && <button onClick={() => act(api(`/messages/${m.id}/pin`, 'POST', {}))}><Pin /> {m.pinned_at ? 'Désépingler' : 'Épingler'}</button>}
            {!mine && <button onClick={onDm}><Reply /> Envoyer un message privé</button>}
            {!mine && <button onClick={() => { const reason = prompt('Pourquoi signaler ce message ?'); if (reason) act(api(`/messages/${m.id}/report`, 'POST', { reason }), false); }}><Flag /> Signaler</button>}
          </div>
        )}
      </div>
    </article>
  );
}
