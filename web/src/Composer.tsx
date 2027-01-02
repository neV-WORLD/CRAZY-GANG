import { ArrowUp, Drama, Mic, Paperclip, Reply, Smile, Square, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { api, safeGet, safeSet, upload, type Uploaded } from './api';
import { Avatar, expr, size } from './ui';
import { EXPRESSIONS, STICKERS } from '../../server/shared';
import type { Boot, Me, Message } from './types';

const EmojiPicker = lazy(() => import('./EmojiPicker'));

export type Outgoing = { roomId: string; clientId: string; body: string; sticker?: string; expression?: string; replyTo?: string; attachments: string[]; error?: string };
export const clientId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

async function compress(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1920 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = img.width * k; c.height = img.height * k;
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob((b) => ok(b && b.size < file.size ? b : file), 'image/jpeg', 0.82));
}

type Job = { key: string; name: string; size: number; progress: number; error?: string; done?: Uploaded; abort: AbortController; blob: Blob; voice: boolean; preview?: string };
type Props = { roomId: string; me: Me; boot: Boot; reply: Message | null; cancelReply: () => void; onSend: (o: Outgoing) => void; onTyping: () => void; onError: (e: unknown) => void };

export default function Composer({ roomId, me, boot, reply, cancelReply, onSend, onTyping, onError }: Props) {
  const draftKey = `cg-draft:${me.id}:${roomId}`;
  const [text, setText] = useState(() => safeGet(draftKey));
  const [tray, setTray] = useState<'' | 'emoji' | 'stickers' | 'expr'>('');
  const [expression, setExpression] = useState(() => (me.prefs.expression && Object.prototype.hasOwnProperty.call(EXPRESSIONS, me.prefs.expression) ? me.prefs.expression : ''));
  const [jobs, setJobs] = useState<Job[]>([]);
  const [mentionDraft, setMentionDraft] = useState<{ start: number; end: number; query: string } | null>(null);
  const [mentionCursor, setMentionCursor] = useState(0);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const keep = useRef(true);
  useEffect(() => () => { keep.current = false; recorder.current?.stop(); }, []);
  useEffect(() => {
    const preference = me.prefs.expression;
    setExpression(preference && Object.prototype.hasOwnProperty.call(EXPRESSIONS, preference) ? preference : '');
  }, [me.id, me.prefs.expression]);
  const area = useRef<HTMLTextAreaElement>(null);
  // Insère l’emoji à l’endroit du curseur.
  function insert(emoji: string) {
    const el = area.current, at = el?.selectionStart ?? text.length, end = el?.selectionEnd ?? at;
    if (text.length + emoji.length > 4000) return;
    change(text.slice(0, at) + emoji + text.slice(end));
    requestAnimationFrame(() => el?.setSelectionRange(at + emoji.length, at + emoji.length));
  }
  const change = (v: string) => { setText(v); safeSet(draftKey, v); onTyping(); };
  const normalizeMention = (value: string) => value.normalize('NFKC').toLocaleLowerCase('fr');
  function findMention(v: string, cursor: number) {
    const at = v.lastIndexOf('@', Math.max(0, cursor - 1));
    if (at < 0 || (at > 0 && !/[\s([{]/u.test(v[at - 1]))) return null;
    const query = v.slice(at + 1, cursor);
    if (/[\\r\\n@]/u.test(query)) return null;
    if (query.endsWith(' ') && boot.members.some((m) => normalizeMention(m.nickname) === normalizeMention(query.trim()))) return null;
    return { start: at, end: cursor, query };
  }
  const mentionMatches = me.permissions.mention && mentionDraft
    ? boot.members.filter((m) => normalizeMention(m.nickname).includes(normalizeMention(mentionDraft.query)))
        .sort((a, b) => {
          const q = normalizeMention(mentionDraft.query);
          return Number(!normalizeMention(a.nickname).startsWith(q)) - Number(!normalizeMention(b.nickname).startsWith(q))
            || a.nickname.localeCompare(b.nickname, 'fr');
        }).slice(0, 7)
    : [];
  function chooseMention(nickname: string) {
    if (!mentionDraft) return;
    const token = '@' + nickname + ' ';
    const next = text.slice(0, mentionDraft.start) + token + text.slice(mentionDraft.end);
    const cursor = mentionDraft.start + token.length;
    change(next);
    setMentionDraft(null);
    setMentionCursor(0);
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(cursor, cursor); });
  }
  const patch = (key: string, p: Partial<Job>) => setJobs((l) => l.map((j) => (j.key === key ? { ...j, ...p } : j)));

  function run(job: Job) {
    patch(job.key, { error: undefined });
    upload(job.blob, job.name, { roomId, voice: job.voice }, (p) => patch(job.key, { progress: Math.min(p, 0.99) }), job.abort.signal) // 100 % seulement après validation serveur
      .then((done) => patch(job.key, { done, progress: 1 }))
      .catch((e) => (job.abort.signal.aborted ? null : patch(job.key, { error: e.message })));
  }
  async function add(blob: Blob, name: string, voice = false) {
    if (blob.size > me.limits.maxFileSize) return onError(new Error(`${name} : ${size(blob.size)}, maximum ${size(me.limits.maxFileSize)}.`));
    const job: Job = { key: clientId(), name, size: blob.size, progress: 0, abort: new AbortController(), blob, voice, preview: blob.type.startsWith('image/') ? URL.createObjectURL(blob) : undefined };
    setJobs((l) => [...l, job]);
    run(job);
  }
  async function pick(files: FileList | null) {
    for (const f of Array.from(files || []).slice(0, 10)) {
      let blob: Blob = f, name = f.name;
      if (/^image\/(jpeg|png|webp)$/.test(f.type) && f.size > 300_000 && (me.prefs.compress || f.size > 4e6) &&
        confirm(`Compresser « ${f.name} » (${size(f.size)}) avant l’envoi ?\nAnnuler = envoyer l’original.`)) {
        blob = await compress(f);
        if (blob !== f) name = f.name.replace(/\.\w+$/, '') + '.jpg';
      }
      add(blob, name);
    }
    if (picker.current) picker.current.value = '';
  }
  async function voice() {
    if (recording) return recorder.current?.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t))!;
      const rec = new MediaRecorder(stream, { mimeType: type });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); setRecording(false);
        if (keep.current) add(new Blob(chunks, { type }), `vocal-${Date.now()}.${type === 'audio/mp4' ? 'm4a' : type.split('/')[1]}`, true);
      };
      recorder.current = rec; rec.start(); setRecording(true);
    } catch { onError(new Error('Micro indisponible ou refusé.')); }
  }
  function send(sticker?: string) {
    const ready = jobs.filter((j) => j.done);
    if (!sticker && jobs.length > ready.length) return onError(new Error('Attends la fin de l’envoi des fichiers, ou retire-les.'));
    if (!sticker && !text.trim() && !ready.length) return;
    onSend({ roomId, clientId: clientId(), body: sticker ? '' : text.trim(), sticker, expression: expression || undefined, replyTo: reply?.id, attachments: sticker ? [] : ready.map((j) => j.done!.id) });
    if (!sticker) { setText(''); safeSet(draftKey, ''); setJobs([]); setMentionDraft(null); }
    setTray('');
  }
  const remove = (j: Job) => { j.abort.abort(); if (j.done) api(`/uploads/${j.done.id}`, 'DELETE').catch(() => {}); setJobs((l) => l.filter((x) => x.key !== j.key)); };
  const p = me.permissions;
  const canFiles = me.limits.media && ['send_images', 'send_gif', 'send_video', 'send_audio', 'send_documents'].some((k) => p[k]);
  return (
    <div className="composer">
      {reply && <div className="replying"><Reply /> {boot.members.find((m) => m.id === reply.user_id)?.nickname} : {reply.body.slice(0, 80) || 'Pièce jointe'} <button onClick={cancelReply} aria-label="Annuler la réponse"><X /></button></div>}
      {jobs.map((j) => (
        <div key={j.key} className="job">
          {j.preview && <img src={j.preview} alt="" />}
          <span className="grow">{j.name} · {size(j.size)}<progress value={j.progress} max={1} />{j.error && <span className="error">{j.error}</span>}</span>
          {j.error && <button onClick={() => run(j)}>Reprendre</button>}
          <button onClick={() => remove(j)} aria-label={`Retirer ${j.name}`}><X /></button>
        </div>
      ))}
      {(tray === 'emoji' || tray === 'stickers') && <div className="tabs tray-tabs">
        <button type="button" className={tray === 'emoji' ? 'on' : ''} onClick={() => setTray('emoji')}>Emojis</button>
        <button type="button" className={tray === 'stickers' ? 'on' : ''} disabled={!p.send_stickers} onClick={() => setTray('stickers')}>Stickers</button>
      </div>}
      {tray === 'emoji' && <Suspense fallback={<p className="muted">Chargement des emojis…</p>}><EmojiPicker onPick={insert} /></Suspense>}
      {tray === 'stickers' && <div className="tray">
        {STICKERS.map((s) => <button key={s} onClick={() => send(s)} aria-label={`Sticker ${s}`}><img src={`/stickers/${s}.svg`} alt="" /></button>)}
        {boot.stickers.map((s) => <button key={s.id} onClick={() => send(s.id)} aria-label={`Sticker ${s.name}`}><img src={`/api/files/${s.id}`} alt="" loading="lazy" /></button>)}
      </div>}
      {tray === 'expr' && <div className="tray">
        <button className={!expression ? 'on' : ''} onClick={() => { setExpression(''); setTray(''); }}>Aucune</button>
        {Object.keys(EXPRESSIONS).map((k) => <button key={k} className={expression === k ? 'on' : ''} onClick={() => { setExpression(k); setTray(''); }} title={k.replace('_', ' ')} aria-label={`Expression ${k.replace('_', ' ')}`}><Avatar m={boot.members.find((m) => m.id === me.id)} expression={k} /></button>)}
      </div>}
      {mentionMatches.length > 0 && mentionDraft && (
        <div className="mention-suggestions" role="listbox" aria-label="Suggestions de membres">
          <div className="mention-suggestions-head"><span>MENTIONNER UN MEMBRE</span><small>{mentionMatches.length} résultat{mentionMatches.length > 1 ? 's' : ''}</small></div>
          {mentionMatches.map((member, index) => (
            <button key={member.id} type="button" role="option" aria-selected={index === mentionCursor}
              data-testid="mention-suggestion" onPointerDown={(e) => e.preventDefault()}
              onMouseEnter={() => setMentionCursor(index)} onClick={() => chooseMention(member.nickname)}>
              <Avatar m={member} size={32} />
              <span><b>@{member.nickname}</b><small>{member.id === me.id ? 'C’est toi' : 'Membre du gang'}</small></span>
              <kbd>{index === mentionCursor ? '↵' : '·'}</kbd>
            </button>
          ))}
          <p>Flèches pour choisir · Entrée pour mentionner</p>
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input ref={picker} type="file" multiple hidden data-testid="file" onChange={(e) => pick(e.target.files)}
          accept=".jpg,.jpeg,.png,.webp,.heic,.gif,.mp4,.webm,.mov,.mp3,.m4a,.ogg,.wav,.pdf,.docx,.xlsx,.pptx,.txt" />
        <button type="button" disabled={!canFiles} title={me.limits.media ? 'Joindre un fichier' : 'Stockage des médias non configuré'} onClick={() => picker.current?.click()} aria-label="Joindre un fichier"><Paperclip /></button>
        <button type="button" onClick={() => setTray(tray === 'emoji' || tray === 'stickers' ? '' : 'emoji')} aria-label="Emojis et stickers"><Smile /></button>
        <button type="button" onClick={() => setTray(tray === 'expr' ? '' : 'expr')} aria-label="Expression de l’avatar">{expr(expression) || <Drama />}</button>
        <textarea ref={area} rows={1} value={text} disabled={!p.send_text} maxLength={4000} placeholder={p.send_text ? 'Ton message…' : 'Envoi de texte désactivé'} aria-label="Message"
          onChange={(e) => { change(e.target.value); setMentionDraft(findMention(e.target.value, e.target.selectionStart)); setMentionCursor(0); }}
          onClick={(e) => { setMentionDraft(findMention(e.currentTarget.value, e.currentTarget.selectionStart)); setMentionCursor(0); }}
          onKeyDown={(e) => {
            if (mentionMatches.length && e.key === 'ArrowDown') { e.preventDefault(); setMentionCursor((n) => (n + 1) % mentionMatches.length); return; }
            if (mentionMatches.length && e.key === 'ArrowUp') { e.preventDefault(); setMentionCursor((n) => (n - 1 + mentionMatches.length) % mentionMatches.length); return; }
            if (mentionMatches.length && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); chooseMention(mentionMatches[mentionCursor]?.nickname || mentionMatches[0].nickname); return; }
            if (e.key === 'Escape' && mentionDraft) { e.preventDefault(); setMentionDraft(null); return; }
            if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); }
          }} />
        {!text.trim() && !jobs.length && me.limits.media && p.send_voice
          ? <button type="button" className={'primary' + (recording ? ' rec' : '')} onClick={voice} aria-label={recording ? 'Terminer la note vocale' : 'Note vocale'}>{recording ? <Square /> : <Mic />}</button>
          : <button className="primary" aria-label="Envoyer"><ArrowUp /></button>}
      </form>
    </div>
  );
}
