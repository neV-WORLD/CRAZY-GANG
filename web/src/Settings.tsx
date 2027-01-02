import { ArrowUpRight, AudioLines, Camera, Download, KeyRound, MonitorSmartphone, MoonStar, Palette, ShieldCheck, SlidersHorizontal, Smartphone, Sparkles, UserRound, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, upload } from './api';
import { Modal } from './ui';
import { EXPRESSIONS } from '../../server/shared';
import type { Me, Prefs } from './types';
import { CUES, tone } from './sound';

const TOGGLES: [keyof Prefs, string, boolean, string][] = [
  ['notify', 'Alertes dans l’application', true, 'Afficher les notifications dans CRAZY GANG.'],
  ['presence', 'Visibilité en ligne', true, 'Autoriser les autres membres à voir ta présence.'],
  ['readReceipts', 'Confirmations de lecture', true, 'Partager les confirmations de lecture des messages.'],
  ['hidePreview', 'Aperçus privés', false, 'Masquer le contenu des messages dans les notifications.'],
  ['dataSaver', 'Économie de données', false, 'Charger les médias uniquement à la demande.'],
  ['compress', 'Compression des images', false, 'Proposer la compression avant un envoi.'],
  ['reduceMotion', 'Animations réduites', false, 'Limiter les mouvements et transitions de l’interface.'],
];
const SECTIONS = [
  { id: 'profil', label: 'Identité', icon: <UserRound />, hint: 'Photo et informations' },
  { id: 'preferences', label: 'Préférences', icon: <SlidersHorizontal />, hint: 'Affichage et confidentialité' },
  { id: 'audio', label: 'Audio', icon: <Volume2 />, hint: 'Sons et notifications' },
  { id: 'securite', label: 'Sécurité', icon: <ShieldCheck />, hint: 'Accès et appareils' },
] as const;
type Section = typeof SECTIONS[number]['id'];
const roleName = (role: string) => role === 'owner' ? 'Propriétaire' : role === 'admin' ? 'Administrateur' : 'Membre';
const NICKNAME_SYMBOLS = ['メ', 'Λ', 'Ω', '乂', 'ツ', '彡', '亗', '々', '〆', '★', '✦', '♛', '•', '・', '×', '☾', '⟡', '꧁', '꧂', '♡', '༒', '𓆩', '𓆪', '『', '』', '【', '】'];

function NicknameSymbolPicker({ onInsert }: { onInsert: (symbol: string) => void }) {
  return <div className="profile-symbol-picker" aria-label="Caractères spéciaux pour le surnom">
    <span>AJOUTER UN SYMBOLE</span>
    <div>{NICKNAME_SYMBOLS.map((symbol) => <button key={symbol} type="button" aria-label={'Ajouter ' + symbol} title={'Ajouter ' + symbol} onClick={() => onInsert(symbol)}>{symbol}</button>)}</div>
  </div>;
}

export default function Settings({ me, reload, onClose, onLogout, onInstall }: { me: Me; reload: () => void; onClose: () => void; onLogout: () => void; onInstall: () => void }) {
  const [section, setSection] = useState<Section>('profil');
  const [msg, setMsg] = useState('');
  const [sessions, setSessions] = useState<any[]>([]);
  const [nickname, setNickname] = useState(me.nickname);
  const [status, setStatus] = useState(me.status || '');
  const [bio, setBio] = useState(me.bio || '');
  const [color, setColor] = useState(me.color || '#35e0ff');
  const [previewUrl, setPreviewUrl] = useState('');
  const [avatarId, setAvatarId] = useState(me.avatar);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [profileBusy, setProfileBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const loadSessions = () => api('/me/sessions').then(setSessions).catch(() => {});
  useEffect(() => { loadSessions(); }, []);
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const save = async (body: object, success = 'Enregistré.') => {
    try { await api('/me', 'PATCH', body); setMsg(success); reload(); return true; }
    catch (e) { setMsg((e as Error).message); return false; }
  };
  const pref = (p: Prefs) => save({ prefs: p }, 'Préférence mise à jour.');
  const canChangeNickname = me.role !== 'member' || me.limits.allowNicknameChange;
  const appendNicknameSymbol = (symbol: string) => setNickname((value) => Array.from(value).length < 24 ? value + symbol : value);
  const updateNickname = (value: string) => {
    const normalized = value.normalize('NFC');
    if (Array.from(normalized).length <= 24) setNickname(normalized);
  };

  async function avatar(f?: File) {
    if (!f) return;
    if (f.size > 2e6) { setMsg('La photo doit peser 2 Mo maximum.'); return; }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(f.type)) {
      setMsg('Format accepté : JPG, PNG, WEBP ou GIF.'); return;
    }
    const local = URL.createObjectURL(f);
    setPreviewUrl(local);
    setUploading(true);
    setUploadProgress(0);
    setMsg('Préparation de ta photo de profil…');
    try {
      const a = await upload(f, f.name, { purpose: 'avatar' }, (p) => setUploadProgress(Math.round(p * 100)));
      const saved = await save({ avatar: a.id }, 'Photo de profil mise à jour.');
      if (saved) { setAvatarId(a.id); setPreviewUrl(''); }
    } catch (e) {
      setMsg((e as Error).message);
      setPreviewUrl('');
    } finally {
      setUploading(false);
      setUploadProgress(0);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function removeAvatar() {
    const saved = await save({ avatar: null }, 'Photo de profil retirée.');
    if (saved) { setAvatarId(null); setPreviewUrl(''); }
  }

  async function profile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setProfileBusy(true);
    await save({ nickname, status, bio, color }, 'Ton profil a été mis à jour.');
    setProfileBusy(false);
  }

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
      } else {
        await (await reg.pushManager.getSubscription())?.unsubscribe();
        await api('/push', 'DELETE');
      }
      await pref({ push: on });
    } catch (e) { setMsg((e as Error).message); }
  }

  function secret(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = Object.fromEntries(new FormData(form)) as any;
    api('/me/secret', 'POST', f).then(() => {
      form.reset();
      setMsg('Secret changé. Les autres appareils sont déconnectés.');
      reload();
      loadSessions();
    }).catch((x) => setMsg(x.message));
  }

  const avatarSrc = previewUrl || (avatarId ? `/api/files/${avatarId}` : '');
  const initial = (nickname.trim()[0] || me.nickname[0] || '?').toUpperCase();
  const tabTitle = SECTIONS.find((s) => s.id === section)?.label || 'Profil';

  return (
    <Modal title="Mon profil" onClose={onClose}>
      <div className="profile-shell">
        <section className="profile-hero">
          <div className="profile-hero-grid" aria-hidden="true" />
          <div className="profile-hero-top">
            <span className="profile-brand">CRAZY GANG <i>/</i> IDENTITY</span>
            <span className="profile-id">ID · {me.id.slice(0, 8).toUpperCase()}</span>
          </div>
          <div className="profile-hero-main">
            <div className="profile-avatar-wrap">
              <div className="profile-avatar-orbit" aria-hidden="true" />
              <div className="profile-avatar-frame" style={{ borderColor: color }}>
                {avatarSrc ? <img data-testid="profile-avatar-preview" src={avatarSrc} alt={`Photo de profil de ${nickname}`} /> : <span className="profile-avatar-fallback" style={{ background: `linear-gradient(145deg, ${color}, #111722 78%)` }}>{initial}</span>}
                {me.prefs.presence !== false && <span className="profile-avatar-online" aria-label="Présence visible" />}
              </div>
              <button type="button" className="profile-camera-button" onClick={() => fileInput.current?.click()} disabled={!me.limits.media || uploading} aria-label="Choisir une photo de profil"><Camera /></button>
            </div>
            <div className="profile-hero-copy">
              <span className="profile-eyebrow">IDENTITÉ DU MEMBRE</span>
              <h1>{nickname || 'Ton profil'}</h1>
              <p>{status || 'Aucun statut personnel défini.'}</p>
              <div className="profile-tags"><span>{roleName(me.role)}</span><span>GANG MEMBER</span></div>
            </div>
            <div className="profile-hero-action">
              <button type="button" onClick={() => fileInput.current?.click()} disabled={!me.limits.media || uploading}>{uploading ? 'Envoi…' : 'Changer la photo'} <b><ArrowUpRight /></b></button>
              {me.avatar && <button type="button" className="profile-remove-photo" onClick={removeAvatar} disabled={uploading}>Retirer</button>}
            </div>
          </div>
          <div className="profile-hero-foot">
            <span><i /> PROFIL PERSONNEL</span>
            <span>ESPACE PRIVÉ · CRAZY GANG</span>
          </div>
          <input ref={fileInput} data-testid="profile-avatar-input" className="profile-file-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" aria-label="Photo de profil" onChange={(e) => void avatar(e.target.files?.[0])} />
          {uploading && <div className="profile-upload-progress" role="status"><div><span>Envoi de la photo</span><b>{uploadProgress}%</b></div><progress value={uploadProgress} max={100} /></div>}
          {!me.limits.media && <p className="profile-media-unavailable">Le stockage des médias n’est pas disponible sur ce serveur.</p>}
          <p className="profile-photo-hint">JPG · PNG · WEBP · GIF · 2 Mo maximum</p>
        </section>

        <nav className="profile-nav" aria-label="Rubriques du profil">
          {SECTIONS.map((s, i) => (
            <button key={s.id} type="button" className={section === s.id ? 'profile-nav-item on' : 'profile-nav-item'} aria-pressed={section === s.id} onClick={() => setSection(s.id)}>
              <span className="profile-nav-icon">{s.icon}</span>
              <span className="profile-nav-copy"><b>{s.label}</b><small>{s.hint}</small></span>
              <span className="profile-nav-index">0{i + 1}</span>
            </button>
          ))}
        </nav>

        {msg && <div className="profile-notice" role="status"><span><Sparkles /></span><p>{msg}</p><button type="button" aria-label="Masquer le message" onClick={() => setMsg('')}><X /></button></div>}

        <div className="profile-section-heading">
          <div><span className="profile-eyebrow">CONFIGURATION / {tabTitle.toUpperCase()}</span><h2>{section === 'profil' ? 'Ta signature.' : section === 'preferences' ? 'Ton expérience.' : section === 'audio' ? 'Ton ambiance.' : 'Ton accès.'}</h2><p>{section === 'profil' ? 'Personnalise la manière dont les autres membres te voient.' : section === 'preferences' ? 'Choisis les règles qui façonnent ton espace.' : section === 'audio' ? 'Ajuste les alertes sonores selon ton rythme.' : 'Protège ton compte et maîtrise tes connexions.'}</p></div>
          <span className="profile-section-mark">{SECTIONS.findIndex((s) => s.id === section) + 1}<small>/ 04</small></span>
        </div>

        {section === 'profil' && <>
          <section className="profile-panel">
            <div className="profile-panel-heading"><span className="profile-panel-icon"><UserRound /></span><div><h3>Identité personnelle</h3><p>Ces informations apparaissent dans les conversations et les espaces du groupe.</p></div></div>
            <form className="profile-form" onSubmit={profile}>
              <label>TON SURNOM<input aria-label="Surnom" name="nickname" value={nickname} onChange={(e) => updateNickname(e.target.value)} minLength={2} maxLength={48} required disabled={!canChangeNickname} /></label>
              {canChangeNickname && <NicknameSymbolPicker onInsert={appendNicknameSymbol} />}
              <p className="profile-nickname-hint">Lettres, symboles, caractères japonais et emoji acceptés · 24 caractères maximum.</p>
              {!canChangeNickname && <p className="profile-field-hint">Le changement de surnom est actuellement désactivé par l’administration.</p>}
              <label>TON STATUT<input aria-label="Statut" name="status" value={status} onChange={(e) => setStatus(e.target.value)} maxLength={80} placeholder="Ex. : Disponible pour discuter…" /></label>
              <label>À PROPOS DE TOI<textarea aria-label="À propos de toi" name="bio" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={280} rows={3} placeholder="Présente-toi en quelques mots…" /></label>
              <div className="profile-color-field">
                <label htmlFor="profile-color">COULEUR DE TON IDENTITÉ</label>
                <div><input id="profile-color" name="color" type="color" value={color} onChange={(e) => setColor(e.target.value)} /><span><b>{color.toUpperCase()}</b><small>Accent personnel · aperçu en direct</small></span><i style={{ background: color }} /></div>
              </div>
              <button className="primary profile-primary" disabled={profileBusy}>{profileBusy ? 'Enregistrement…' : 'Enregistrer mon profil'} <span><ArrowUpRight /></span></button>
            </form>
          </section>
          <section className="profile-preview-card" style={{ borderColor: `${color}55` }}>
            <div className="profile-preview-top"><span>APERÇU MEMBRE</span><span>LIVE PREVIEW</span></div>
            <div className="profile-preview-main">
              <div className="profile-preview-avatar" style={{ borderColor: color }}>
                {avatarSrc ? <img src={avatarSrc} alt="" /> : <span style={{ background: `linear-gradient(145deg, ${color}, #111722)` }}>{initial}</span>}
              </div>
              <div><b>{nickname || 'Ton surnom'}</b><p>{status || 'Aucun statut défini'}</p></div>
              <i style={{ background: color }} />
            </div>
            <div className="profile-preview-bottom"><span>CRAZY GANG MEMBER</span><span>IDENTITÉ PERSONNALISÉE</span></div>
          </section>
        </>}

        {section === 'preferences' && <>
          <section className="profile-panel">
            <div className="profile-panel-heading"><span className="profile-panel-icon"><Palette /></span><div><h3>Univers visuel</h3><p>Choisis l’atmosphère de ton interface.</p></div></div>
            <div className="profile-theme-grid">
              <button type="button" className={me.prefs.theme === 'holo' || !me.prefs.theme ? 'profile-theme-card holo selected' : 'profile-theme-card holo'} aria-pressed={me.prefs.theme === 'holo' || !me.prefs.theme} onClick={() => void pref({ theme: 'holo' })}><span className="profile-theme-preview"><i /><i /><i /></span><b>Holographique</b><small>Cyan · Interface futuriste</small><em>{me.prefs.theme === 'holo' || !me.prefs.theme ? 'ACTIF' : 'SÉLECTIONNER'}</em></button>
              <button type="button" className={me.prefs.theme === 'ember' ? 'profile-theme-card ember selected' : 'profile-theme-card ember'} aria-pressed={me.prefs.theme === 'ember'} onClick={() => void pref({ theme: 'ember' })}><span className="profile-theme-preview"><i /><i /><i /></span><b>Braise</b><small>Rouge · Ambiance intense</small><em>{me.prefs.theme === 'ember' ? 'ACTIF' : 'SÉLECTIONNER'}</em></button>
            </div>
            <label className="profile-expression">EXPRESSION DE TON AVATAR<select aria-label="Expression favorite" value={me.prefs.expression || 'auto'} onChange={(e) => void pref({ expression: e.target.value })}>
              <option value="auto">Automatique — ambiance du salon</option><option value="off">Aucune expression</option>
              {Object.entries(EXPRESSIONS).map(([k, v]) => <option key={k} value={k}>{v} {k.replace('_', ' ')}</option>)}
            </select></label>
          </section>
          <section className="profile-panel">
            <div className="profile-panel-heading"><span className="profile-panel-icon"><SlidersHorizontal /></span><div><h3>Comportement et confidentialité</h3><p>Définis ce que l’application partage et affiche.</p></div></div>
            <div className="profile-toggle-list">{TOGGLES.map(([k, label, def, description]) => <label key={k} className="profile-toggle"><span><b>{label}</b><small>{description}</small></span><input type="checkbox" checked={(me.prefs[k] as boolean) ?? def} onChange={(e) => void pref({ [k]: e.target.checked })} /></label>)}</div>
            {me.vapidPublicKey ? <label className="profile-toggle profile-push-toggle"><span><b>Notifications push sur cet appareil</b><small>Recevoir une alerte même lorsque l’application est fermée.</small></span><input type="checkbox" checked={!!me.prefs.push} onChange={(e) => void push(e.target.checked)} /></label> : <p className="profile-field-hint">Les notifications push ne sont pas configurées sur le serveur.</p>}
          <label className="profile-toggle profile-push-toggle"><span><b>Alertes prioritaires du groupe</b><small>Pour les salons de groupe, passer outre la sourdine du salon, « Ne pas déranger » et les heures calmes. Les blocages individuels et les autorisations du téléphone ou du navigateur restent respectés.</small></span><input type="checkbox" checked={!!me.prefs.priorityGroupNotifications} onChange={(e) => void pref({ priorityGroupNotifications: e.target.checked })} /></label>
          </section>
        </>}

        {section === 'audio' && <>
          <section className="profile-panel">
            <div className="profile-panel-heading"><span className="profile-panel-icon"><Volume2 /></span><div><h3>Signature sonore</h3><p>Active les sons utiles et règle leur intensité.</p></div></div>
            <div className="profile-volume"><label htmlFor="profile-volume">VOLUME GÉNÉRAL</label><div><input id="profile-volume" type="range" min="0" max="1" step="0.1" defaultValue={me.prefs.volume ?? 0.5} onPointerUp={(e) => void pref({ volume: +e.currentTarget.value })} onKeyUp={(e) => void pref({ volume: +e.currentTarget.value })} /><b>{Math.round((me.prefs.volume ?? .5) * 100)}%</b></div></div>
            <div className="profile-toggle-list">
              <label className="profile-toggle"><span><b>Activer les sons</b><small>Contrôle général des effets sonores.</small></span><input type="checkbox" checked={me.prefs.sound ?? true} onChange={(e) => void pref({ sound: e.target.checked })} /></label>
              <label className="profile-toggle"><span><b>Ne pas déranger</b><small>Mettre les alertes sonores en pause.</small></span><input type="checkbox" checked={!!me.prefs.dnd} onChange={(e) => void pref({ dnd: e.target.checked })} /></label>
              <label className="profile-toggle"><span><b>Son dans la conversation ouverte</b><small>Jouer un son même lorsque tu consultes déjà le salon.</small></span><input type="checkbox" checked={!!me.prefs.soundOpenRoom} onChange={(e) => void pref({ soundOpenRoom: e.target.checked })} /></label>
            </div>
          </section>
          <section className="profile-panel">
            <div className="profile-panel-heading"><span className="profile-panel-icon"><AudioLines /></span><div><h3>Événements sonores</h3><p>Choisis les alertes à entendre et teste chacune d’elles.</p></div></div>
            <div className="profile-cue-list">{CUES.map(([cue, key, label]) => <div key={cue} className="profile-cue"><label><input type="checkbox" checked={(me.prefs[key] as boolean) ?? true} onChange={(e) => void pref({ [key]: e.target.checked })} /><span><b>{label}</b><small>Effet sonore de notification</small></span></label><button type="button" onClick={() => tone(cue, me.prefs.volume ?? 0.5)} aria-label={`Écouter : ${label}`}>▶</button></div>)}</div>
          </section>
          <section className="profile-panel">
            <div className="profile-panel-heading"><span className="profile-panel-icon"><MoonStar /></span><div><h3>Heures calmes</h3><p>Définis une période pendant laquelle tu souhaites moins de notifications.</p></div></div>
            <div className="profile-quiet-hours"><label>DÉBUT<input type="time" aria-label="Début des heures calmes" defaultValue={me.prefs.quietStart || ''} onBlur={(e) => void pref({ quietStart: e.target.value })} /></label><span>→</span><label>FIN<input type="time" aria-label="Fin des heures calmes" defaultValue={me.prefs.quietEnd || ''} onBlur={(e) => void pref({ quietEnd: e.target.value })} /></label></div>
          </section>
        </>}

        {section === 'securite' && <>
          <section className="profile-panel">
            <div className="profile-panel-heading"><span className="profile-panel-icon"><KeyRound /></span><div><h3>Protection du compte</h3><p>Renforce l’accès à ton compte CRAZY GANG.</p></div></div>
            <form className="profile-security-form" onSubmit={secret}>
              <label>SECRET ACTUEL<input name="current" type="password" required autoComplete="current-password" /></label>
              <label>NOUVEAU SECRET<input name="next" type="password" required minLength={8} autoComplete="new-password" /></label>
              <button>Changer mon secret <span><ArrowUpRight /></span></button>
            </form>
          </section>
          <section className="profile-panel">
            <div className="profile-panel-heading"><span className="profile-panel-icon"><MonitorSmartphone /></span><div><h3>Appareils connectés</h3><p>Révoque les sessions que tu ne reconnais plus.</p></div><span className="profile-session-count">{sessions.length}</span></div>
            <div className="profile-session-list">{sessions.map((s) => <div key={s.id} className="profile-session"><span className="profile-session-icon">{s.current ? <Smartphone /> : <MonitorSmartphone />}</span><span><b>{s.current ? 'Cet appareil' : (s.user_agent || 'Autre appareil').slice(0, 72)}</b><small>{s.current ? 'Session actuelle' : 'Autre session active'}</small></span>{!s.current && <button type="button" onClick={() => api(`/me/sessions/${s.id}`, 'DELETE').then(loadSessions).catch((e) => setMsg(e.message))}>Déconnecter</button>}</div>)}</div>
          </section>
          <section className="profile-device-card"><span><Download /></span><div><b>Emporter CRAZY GANG</b><small>Installe l’application sur ton téléphone ou ton ordinateur.</small></div><button type="button" onClick={onInstall}>Installer</button></section>
          <button className="profile-logout" type="button" onClick={() => api('/logout', 'POST', {}).finally(onLogout)}>Se déconnecter</button>
        </>}
      </div>
    </Modal>
  );
}
