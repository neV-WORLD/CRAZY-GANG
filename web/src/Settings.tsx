import { useEffect, useState, type FormEvent } from 'react';
import { api, upload } from './api';
import { Modal } from './ui';
import { EXPRESSIONS } from '../../server/shared';
import type { Me, Prefs } from './types';
import { CUES, tone } from './sound';

const TOGGLES: [keyof Prefs, string, boolean][] = [
  ['notify', 'Alertes dans l’application', true], ['presence', 'Montrer que je suis en ligne', true],
  ['readReceipts', 'Partager mes confirmations de lecture', true], ['hidePreview', 'Masquer le contenu dans les notifications', false],
  ['dataSaver', 'Économie de données (médias à la demande)', false], ['compress', 'Proposer la compression des images', false], ['reduceMotion', 'Réduire les animations', false],
];
export default function Settings({ me, reload, onClose, onLogout, onInstall }: { me: Me; reload: () => void; onClose: () => void; onLogout: () => void; onInstall: () => void }) {
  const [msg, setMsg] = useState('');
  const [sessions, setSessions] = useState<any[]>([]);
  const loadSessions = () => api('/me/sessions').then(setSessions).catch(() => {});
  useEffect(() => { loadSessions(); }, []);
  const save = (body: object) => api('/me', 'PATCH', body).then(() => { setMsg('Enregistré.'); reload(); }).catch((e) => setMsg(e.message));
  const pref = (p: Prefs) => save({ prefs: p });
  async function push(on: boolean) {
    try {
      if (!('PushManager' in window)) throw new Error('Ce navigateur ne gère pas les notifications push. Les alertes dans l’application restent actives.');
      const reg = await navigator.serviceWorker.ready;
      if (on) {
        if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications refusées par l’appareil.');
        const key = Uint8Array.from(atob(me.vapidPublicKey!.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
        const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
        const j = sub.toJSON();
        await api('/push', 'POST', { endpoint: j.endpoint, keys: j.keys });
      } else { await (await reg.pushManager.getSubscription())?.unsubscribe(); await api('/push', 'DELETE'); }
      await pref({ push: on });
    } catch (e: any) { setMsg(e.message); }
  }
  async function avatar(f?: File) {
    if (!f) return;
    try { const a = await upload(f, f.name, { purpose: 'avatar' }, () => {}); await save({ avatar: a.id }); }
    catch (e: any) { setMsg(e.message); }
  }
  function profile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as any;
    save({ nickname: f.nickname, status: f.status, color: f.color });
  }
  function secret(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = Object.fromEntries(new FormData(form)) as any;
    api('/me/secret', 'POST', f).then(() => { form.reset(); setMsg('Secret changé. Les autres appareils sont déconnectés.'); reload(); }).catch((x) => setMsg(x.message));
  }
  return (
    <Modal title="Mon profil" onClose={onClose}>
      {msg && <p className="note" role="status">{msg}</p>}
      <form onSubmit={profile}>
        <label>Surnom<input name="nickname" defaultValue={me.nickname} disabled={me.role === 'member' && !me.limits.allowNicknameChange} /></label>
        <label>Statut<input name="status" defaultValue={me.status} maxLength={80} /></label>
        <label>Couleur<input name="color" type="color" defaultValue={me.color} /></label>
        <button className="primary">Enregistrer le profil</button>
      </form>
      {me.limits.media && <label>Photo d’avatar (2 Mo max)<input type="file" accept=".jpg,.jpeg,.png,.webp,.gif" onChange={(e) => avatar(e.target.files?.[0])} /></label>}
      {me.avatar && <button onClick={() => save({ avatar: null })}>Retirer la photo</button>}
      <h3>Préférences</h3>
      <label>Thème<select value={me.prefs.theme || 'holo'} onChange={(e) => pref({ theme: e.target.value as Prefs['theme'] })}><option value="holo">Holographique (cyan)</option><option value="ember">Braise (rouge)</option></select></label>
      <label>Expression favorite<select value={me.prefs.expression || ''} onChange={(e) => pref({ expression: e.target.value })}><option value="">Aucune</option>{Object.entries(EXPRESSIONS).map(([k, v]) => <option key={k} value={k}>{v} {k.replace('_', ' ')}</option>)}</select></label>
      {TOGGLES.map(([k, label, def]) => <label key={k} className="check"><input type="checkbox" checked={(me.prefs[k] as boolean) ?? def} onChange={(e) => pref({ [k]: e.target.checked })} />{label}</label>)}
      {me.vapidPublicKey ? <label className="check"><input type="checkbox" checked={!!me.prefs.push} onChange={(e) => push(e.target.checked)} />Notifications push sur cet appareil</label> : <p className="muted">Notifications push non configurées sur le serveur.</p>}
      <h3>Sons</h3>
      <label className="check"><input type="checkbox" checked={me.prefs.sound ?? true} onChange={(e) => pref({ sound: e.target.checked })} />Activer les sons</label>
      <label className="check"><input type="checkbox" checked={!!me.prefs.dnd} onChange={(e) => pref({ dnd: e.target.checked })} />Ne pas déranger</label>
      <label>Volume<input type="range" min="0" max="1" step="0.1" defaultValue={me.prefs.volume ?? 0.5} onPointerUp={(e) => pref({ volume: +e.currentTarget.value })} onKeyUp={(e) => pref({ volume: +e.currentTarget.value })} /></label>
      {CUES.map(([cue, key, label]) => (
        <div key={cue} className="line">
          <label className="check grow"><input type="checkbox" checked={(me.prefs[key] as boolean) ?? true} onChange={(e) => pref({ [key]: e.target.checked })} />{label}</label>
          <button type="button" onClick={() => tone(cue, me.prefs.volume ?? 0.5)} aria-label={`Écouter : ${label}`}>▶</button>
        </div>
      ))}
      <label className="check"><input type="checkbox" checked={!!me.prefs.soundOpenRoom} onChange={(e) => pref({ soundOpenRoom: e.target.checked })} />Son aussi pour la conversation ouverte</label>
      <div className="line"><span className="grow">Heures calmes</span>
        <input type="time" aria-label="Début des heures calmes" defaultValue={me.prefs.quietStart || ''} onBlur={(e) => pref({ quietStart: e.target.value })} />
        <input type="time" aria-label="Fin des heures calmes" defaultValue={me.prefs.quietEnd || ''} onBlur={(e) => pref({ quietEnd: e.target.value })} />
      </div>
      <h3>Sécurité</h3>
      <form onSubmit={secret}>
        <label>Secret actuel<input name="current" type="password" required autoComplete="current-password" /></label>
        <label>Nouveau secret<input name="next" type="password" required minLength={8} autoComplete="new-password" /></label>
        <button>Changer le secret</button>
      </form>
      {sessions.map((s) => <div key={s.id} className="line"><span className="grow">{s.current ? 'Cet appareil' : s.user_agent.slice(0, 60) || 'Autre appareil'}</span>{!s.current && <button onClick={() => api(`/me/sessions/${s.id}`, 'DELETE').then(loadSessions)}>Déconnecter</button>}</div>)}
      <button onClick={onInstall}>📲 Installer l’application</button>
      <button className="danger" onClick={() => api('/logout', 'POST', {}).finally(onLogout)}>Se déconnecter</button>
    </Modal>
  );
}
