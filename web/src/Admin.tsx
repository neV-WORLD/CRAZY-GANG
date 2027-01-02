import { Activity as ActivityIcon, ArrowUpRight, ChevronDown, Clock3, Database, Download, FileText, Flag, HardDrive, Hash, History, Link2, MessageSquare, Plus, RefreshCw, SlidersHorizontal, Sparkles, Sticker, Users, X, Layers, Globe } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, upload } from './api';
import { Modal, size } from './ui';
import { PERMISSIONS } from '../../server/shared';
import type { Me } from './types';
import AdminCommunity from './AdminCommunity';

const SECTIONS = [
  { id: 'Membres', icon: <Users />, hint: 'Accès et permissions' },
  { id: 'Salons', icon: <Hash />, hint: 'Espaces du groupe' },
  { id: 'Stockage', icon: <HardDrive />, hint: 'Médias et quotas' },
  { id: 'Activité', icon: <ActivityIcon />, hint: 'Sécurité et suivi' },
  { id: 'Communauté', icon: <Globe />, hint: 'Accès, fonds et identité' },
] as const;

const roleName = (role: string) => role === 'owner' ? 'Propriétaire' : role === 'admin' ? 'Administrateur' : 'Membre';
const statusName = (status: string) => status === 'active' ? 'Actif' : status === 'suspended' ? 'Suspendu' : 'Retiré';
const SPECIAL_NAME_SYMBOLS = ['メ', 'Λ', 'Ω', '乂', 'ツ', '彡', '亗', '々', '〆', '★', '✦', '♛', '•', '・', '×', '☾', '⟡', '꧁', '꧂'];

function NameSymbolPicker({ onInsert }: { onInsert: (symbol: string) => void }) {
  return <div className="admin-symbol-picker" aria-label="Caractères spéciaux">
    <span>AJOUT RAPIDE</span>
    <div>{SPECIAL_NAME_SYMBOLS.map((symbol) => <button key={symbol} type="button" aria-label={'Ajouter ' + symbol} title={'Ajouter ' + symbol} onClick={() => onInsert(symbol)}>{symbol}</button>)}</div>
  </div>;
}
const dateLabel = (value: string) => new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

export default function Admin({ me, onClose }: { me: Me; onClose: () => void }) {
  const [tab, setTab] = useState<(typeof SECTIONS)[number]['id']>('Membres');
  const [d, setD] = useState<any>();
  const [msg, setMsg] = useState('');
  const [link, setLink] = useState('');
  const [groupName, setGroupName] = useState('CRΛZYメGΛNG');
  const load = () => api('/admin/overview').then(setD).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);
  useEffect(() => { if (d?.settings?.groupName) setGroupName(d.settings.groupName); }, [d?.settings?.groupName]);
  const act = (p: Promise<unknown>) => p.then(() => { setMsg('Modification enregistrée.'); load(); }).catch((e) => setMsg(e.message));
  const invite = (body: object) => api('/admin/invitations', 'POST', body).then((r) => { setLink(location.origin + r.path); setMsg('Invitation créée.'); load(); }).catch((e) => setMsg(e.message));
  const can = me.permissions;

  if (!d) return (
    <Modal title="Centre d’administration" onClose={onClose}>
      <div className="admin-loading"><span className="admin-loading-orb">CG</span><b>Initialisation du centre de contrôle</b><small>{msg || 'Récupération des données du groupe…'}</small></div>
    </Modal>
  );

  const rank = (r: string) => (r === 'owner' ? 3 : r === 'admin' ? 2 : 1);
  const ratio = d.settings.storageLimit ? d.usage.bytes / d.settings.storageLimit : 0;
  const online = d.online;
  const activeRooms = d.rooms.filter((r: any) => r.enabled).length;
  const pendingReports = d.reports.length;
  const pageMeta = {
    Membres: { eyebrow: 'COMMUNAUTÉ', title: 'Les membres du Gang', description: 'Gère les accès, les rôles et les autorisations de chaque personne.' },
    Salons: { eyebrow: 'ESPACES', title: 'Organisation des salons', description: 'Configure les espaces de discussion et les contenus partagés.' },
    Stockage: { eyebrow: 'RESSOURCES', title: 'Stockage et paramètres', description: 'Surveille les fichiers et maîtrise les limites de la plateforme.' },
    Activité: { eyebrow: 'SURVEILLANCE', title: 'Activité du QG', description: 'Consulte les signalements, les événements et les traces administratives.' },
    Communauté: { eyebrow: 'COMMUNAUTÉ', title: 'Contrôle communautaire', description: 'Gère les demandes d’accès et les arrière-plans partagés.' },
  }[tab];

  function settings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    act(api('/admin/settings', 'PATCH', {
      storageLimit: Math.round(Number(f.get('storage')) * 1e9),
      maxFileSize: Math.round(Number(f.get('file')) * 1e6),
      messagesPerMinute: Number(f.get('rate')),
      allowNicknameChange: f.get('nick') === 'on',
      disabledTypes: String(f.get('types')).split(/[\\s,.]+/).filter(Boolean),
    }));
  }

  return (
    <Modal title="Centre d’administration" onClose={onClose}>
      <div className="admin-shell">
        <section className="admin-hero">
          <div className="admin-hero-orbit" aria-hidden="true" />
          <div className="admin-hero-top">
            <span className="admin-brand-mark">CG<span> /</span> OS</span>
            <span className="admin-secure"><i /> ACCÈS ADMINISTRATEUR</span>
          </div>
          <div className="admin-hero-main">
            <div className="admin-hero-copy">
              <span className="admin-eyebrow">COMMAND CENTER · {d.settings.groupName}</span>
              <h1>Contrôle du <em>Gang.</em></h1>
              <p>Le centre de pilotage de votre communauté.</p>
            </div>
            <div className="admin-hero-control">
              <span className="admin-live"><i /> SYSTÈME ACTIF</span>
              <button type="button" className="admin-refresh" onClick={load} aria-label="Actualiser les données"><RefreshCw /> <span>Actualiser</span></button>
            </div>
          </div>
          <div className="admin-hero-foot">
            <span>SESSION : <b>{me.nickname}</b></span>
            <span>NIVEAU : <b>{roleName(me.role).toUpperCase()}</b></span>
            <span>CANAL : <b>PRIVÉ</b></span>
          </div>
        </section>

        <section className="admin-metrics" aria-label="Vue d’ensemble">
          <article className="admin-metric admin-metric-members"><span className="admin-metric-icon"><Users /></span><small>MEMBRES</small><strong>{d.members.length}</strong><span>{online} connecté(s) actuellement</span></article>
          <article className="admin-metric"><span className="admin-metric-icon"><Hash /></span><small>SALONS OUVERTS</small><strong>{activeRooms}<i> / {d.rooms.length}</i></strong><span>Espaces accessibles</span></article>
          <article className="admin-metric"><span className="admin-metric-icon"><Flag /></span><small>À EXAMINER</small><strong>{pendingReports}</strong><span>{pendingReports ? 'Signalement(s) en attente' : 'Aucun signalement en attente'}</span></article>
          <article className="admin-metric"><span className="admin-metric-icon"><MessageSquare /></span><small>MESSAGES · 24 H</small><strong>{d.stats.messages24h}</strong><span>{d.stats.messages} au total</span></article>
        </section>

        <nav className="admin-nav" aria-label="Sections administration">
          {SECTIONS.map((s, i) => (
            <button key={s.id} type="button" className={tab === s.id ? 'admin-nav-item on' : 'admin-nav-item'} aria-label={s.id} title={s.hint} aria-pressed={tab === s.id} onClick={() => setTab(s.id)}>
              <span className="admin-nav-icon">{s.icon}</span>
              <span className="admin-nav-copy"><b>{s.id}</b><small>{s.hint}</small></span>
              <span className="admin-nav-index">0{i + 1}</span>
            </button>
          ))}
        </nav>

        {msg && <div className="admin-notice" role="status"><span><Sparkles /></span><p>{msg}</p><button type="button" onClick={() => setMsg('')} aria-label="Masquer le message"><X /></button></div>}
        {ratio >= 0.7 && <div className="admin-warning"><b>Attention au stockage</b><span>{Math.round(ratio * 100)} % du quota utilisé{ratio >= 0.85 ? ' — libère de l’espace rapidement.' : '.'}</span></div>}

        <div className="admin-section-heading">
          <div><span className="admin-eyebrow">{pageMeta.eyebrow} / 0{SECTIONS.findIndex((s) => s.id === tab) + 1}</span><h2>{pageMeta.title}</h2><p>{pageMeta.description}</p></div>
          <span className="admin-section-count">{tab === 'Membres' ? d.members.length : tab === 'Salons' ? d.rooms.length : tab === 'Stockage' ? d.files.length : pendingReports + d.errors.length + d.logs.length}<small>ÉLÉMENTS</small></span>
        </div>

        {tab === 'Communauté' && <AdminCommunity me={me} />}

        {tab === 'Membres' && <>
          {can.manage_members && <section className="admin-panel admin-invite-panel">
            <div className="admin-panel-heading"><span className="admin-panel-icon"><Plus /></span><div><h3>Nouvelle invitation</h3><p>Crée un accès individuel et temporaire au Gang.</p></div></div>
            <form className="admin-invite-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); invite({ label: f.get('label'), hours: Number(f.get('hours')) }); }}>
              <label>DESTINATAIRE<input name="label" placeholder="Ex. : Nouveau membre" aria-label="Libellé de l’invitation" /></label>
              <label>VALIDITÉ<select name="hours" aria-label="Durée"><option value="24">24 heures</option><option value="72">3 jours</option><option value="168">7 jours</option></select></label>
              <button className="primary admin-primary">Créer une invitation <span><ArrowUpRight /></span></button>
            </form>
            {link && <div className="admin-invite-result"><div><b>Invitation prête</b><small>Lien à usage unique · affiché une seule fois</small></div><input readOnly value={link} data-testid="invite-link" onFocus={(e) => e.target.select()} /><button type="button" onClick={() => navigator.clipboard.writeText(link).then(() => setMsg('Lien copié.'))}>Copier le lien</button></div>}
          </section>}

          <div className="admin-subheading"><div><h3>Effectif du groupe</h3><p>Chaque fiche donne accès aux commandes autorisées sur ce membre.</p></div><span>{d.members.filter((m: any) => m.status === 'active').length} ACTIFS</span></div>
          <div className="admin-member-grid">
            {d.members.map((m: any) => {
              const editable = can.manage_members && m.id !== me.id && rank(me.role) > rank(m.role);
              const patch = (body: object) => act(api(`/admin/members/${m.id}`, 'PATCH', body));
              return (
                <details key={m.id} className="member admin-member">
                  <summary className="admin-member-summary">
                    <span className="admin-member-avatar">{m.nickname.slice(0, 1).toUpperCase()}</span>
                    <span className="admin-member-identity"><b>{m.nickname}</b><small>{roleName(m.role)} · {m.sessions} session(s)</small></span>
                    <span className={`admin-pill ${m.status === 'active' ? 'is-active' : m.status === 'suspended' ? 'is-suspended' : 'is-removed'}`}><i />{statusName(m.status)}</span>
                    <span className="admin-member-chevron"><ChevronDown /></span>
                  </summary>
                  <div className="admin-member-body">
                    {!editable ? <p className="muted">Ce compte est protégé par la hiérarchie des rôles.</p> : <>
                      <div className="admin-actions">
                        {m.status === 'active' ? <button type="button" onClick={() => patch({ status: 'suspended' })}>Suspendre</button> : <button type="button" onClick={() => patch({ status: 'active' })}>Réactiver</button>}
                        {m.status !== 'removed' && <button type="button" className="danger" onClick={() => confirm(`Retirer ${m.nickname} du groupe ?`) && patch({ status: 'removed' })}>Retirer</button>}
                        <button type="button" onClick={() => act(api(`/admin/members/${m.id}/sessions`, 'DELETE'))}>Couper les sessions</button>
                        <button type="button" onClick={() => invite({ userId: m.id, hours: 24 })}>Réinitialiser l’accès</button>
                        {me.role === 'owner' && <button type="button" onClick={() => patch({ role: m.role === 'admin' ? 'member' : 'admin' })}>{m.role === 'admin' ? 'Rétrograder' : 'Nommer admin'}</button>}
                      </div>
                      <div className="admin-permission-heading">AUTORISATIONS INDIVIDUELLES</div>
                      <div className="perms admin-perms">{Object.entries(PERMISSIONS).map(([k, label]) => <label key={k} className="check"><input type="checkbox" checked={m.permissions[k]} onChange={(e) => patch({ permissions: { [k]: e.target.checked } })} />{label}</label>)}</div>
                    </>}
                  </div>
                </details>
              );
            })}
          </div>
          <section className="admin-panel admin-invitations">
            <div className="admin-panel-heading"><span className="admin-panel-icon"><History /></span><div><h3>Historique des invitations</h3><p>Suivi des liens créés, utilisés ou révoqués.</p></div></div>
            <div className="admin-record-list">
              {d.invitations.map((i: any) => <div key={i.id} className="admin-record">
                <span className="admin-record-symbol"><Link2 /></span><span className="grow"><b>{i.resetFor ? `Réinitialisation de ${i.resetFor}` : i.label || 'Invitation'}</b><small>{i.state}</small></span>
                <span className={`admin-pill ${i.state === 'active' ? 'is-active' : 'is-neutral'}`}>{i.state}</span>
                {i.state === 'active' && can.manage_members && <button type="button" className="admin-record-action" onClick={() => act(api(`/admin/invitations/${i.id}`, 'DELETE'))}>Révoquer</button>}
              </div>)}
              {!d.invitations.length && <p className="admin-empty">Aucune invitation enregistrée.</p>}
            </div>
          </section>
        </>}

        {tab === 'Salons' && (can.manage_rooms ? <>
          {me.role === 'owner' && <section className="admin-panel admin-group-identity">
            <div className="admin-panel-heading"><span className="admin-panel-icon"><Sparkles /></span><div><h3>Identité du groupe</h3><p>Le nom affiché dans l’application et sur l’écran de connexion.</p></div></div>
            <form onSubmit={(e) => { e.preventDefault(); act(api('/admin/settings', 'PATCH', { groupName })); }}>
              <label>NOM DU GROUPE<input aria-label="Nom du groupe" value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={80} /></label>
              <NameSymbolPicker onInsert={(symbol) => setGroupName((value) => value + symbol)} />
              <small className="admin-name-help">De 2 à 40 caractères Unicode : lettres stylisées, symboles et emoji acceptés.</small>
              <button className="primary admin-primary" aria-label="Enregistrer le nom du groupe">Enregistrer le nom du groupe <span><ArrowUpRight /></span></button>
            </form>
          </section>}
          <div className="admin-room-grid">
            {d.rooms.filter((r: any) => r.kind === 'theme').map((r: any, i: number) => <article key={r.id} className="admin-room-card">
              <div className="admin-room-card-top"><span className="admin-room-icon">{r.emoji}</span><span className={r.enabled ? 'admin-room-state is-active' : 'admin-room-state'}><i />{r.enabled ? 'OUVERT' : 'FERMÉ'}</span></div>
              <span className="admin-room-index">{r.parentId ? 'SOUS-SALON' : 'ESPACE'} / 0{i + 1}</span><h3>{r.name}</h3>{r.parentId && <small className="admin-room-parent">↳ {d.rooms.find((p: any) => p.id === r.parentId)?.name || 'Salon parent'}</small>}<p>{r.enabled ? 'Accessible aux membres autorisés.' : 'Actuellement masqué aux membres.'}</p>
              <div className="admin-room-actions">
                <button type="button" onClick={() => { const name = prompt('Nouveau nom', r.name); if (name) act(api(`/admin/rooms/${r.id}`, 'PATCH', { name })); }}>Renommer</button>
                <button type="button" className={r.enabled ? 'danger' : 'primary admin-primary'} aria-label={`${r.enabled ? 'Fermer' : 'Ouvrir'} ${r.name}`} onClick={() => act(api(`/admin/rooms/${r.id}`, 'PATCH', { enabled: !r.enabled }))}>{r.enabled ? 'Fermer le salon' : 'Ouvrir le salon'}</button>
                <button type="button" className="danger" onClick={() => { if (confirm(`Supprimer « ${r.name} » ? Les salons contenant des messages doivent être archivés pour conserver leur historique.`)) act(api(`/admin/rooms/${r.id}`, 'DELETE')); }}>Supprimer</button>
              </div>
            </article>)}
          </div>
          <section className="admin-panel admin-create-room">
            <div className="admin-panel-heading"><span className="admin-panel-icon"><Plus /></span><div><h3>Créer un espace</h3><p>Ajoute un nouveau salon thématique à la communauté.</p></div></div>
            <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); e.currentTarget.reset(); act(api('/admin/rooms', 'POST', { name: f.get('name'), parentRoomId: f.get('parentRoomId') || null })); }}>
              <label>NOM DU SALON<input name="name" placeholder="Ex. : Cinéma, Manga, Gaming…" required aria-label="Nom du salon" /></label>
              <label>SOUS-SALON DE<select name="parentRoomId" defaultValue=""><option value="">Aucun · salon principal</option>{d.rooms.filter((r: any) => r.kind === 'theme' && !r.parentId).map((r: any) => <option key={r.id} value={r.id}>{r.emoji} {r.name}</option>)}</select></label>
              <button className="primary admin-primary">Ajouter le salon <span><ArrowUpRight /></span></button>
            </form>
          </section>
          {me.limits.media && <section className="admin-panel admin-sticker-upload"><div className="admin-panel-heading"><span className="admin-panel-icon"><Sticker /></span><div><h3>Identité visuelle du Gang</h3><p>Ajoute un sticker partagé (image autorisée, 2 Mo maximum).</p></div></div><label className="admin-upload-zone"><span>＋</span><b>Choisir un fichier image</b><small>JPG · PNG · WEBP · GIF</small><input type="file" accept=".jpg,.jpeg,.png,.webp,.gif" onChange={(e) => { const f = e.target.files?.[0]; if (f) act(upload(f, f.name, { purpose: 'sticker' }, () => {})); }} /></label></section>}
        </> : <p className="admin-empty">Le droit « Gérer les salons » est requis pour modifier ces espaces.</p>)}

        {tab === 'Stockage' && <>
          <section className="admin-storage-card">
            <div className="admin-storage-top"><div><span className="admin-eyebrow">CAPACITÉ DU GROUPE</span><h3>Stockage des médias</h3><p>Les pièces jointes partagées dans les salons.</p></div><span className="admin-storage-percent">{Math.round(ratio * 100)}<small>%</small></span></div>
            <progress value={Math.min(1, Math.max(0, ratio))} max={1} />
            <div className="admin-storage-figures"><div><b>{size(d.usage.bytes)}</b><small>UTILISÉS</small></div><div><b>{size(d.settings.storageLimit)}</b><small>QUOTA TOTAL</small></div><div><b>{d.usage.files}</b><small>FICHIERS</small></div></div>
          </section>
          <div className="admin-data-strip"><div><span><Database /></span><small>BASE DE DONNÉES</small><b>{size(d.stats.dbBytes)}</b></div><p>Capacité déterminée par l’offre Neon actuelle. Les messages privés ne figurent pas dans les exports du groupe.</p></div>
          {me.role === 'owner' && <section className="admin-panel admin-settings-panel">
            <div className="admin-panel-heading"><span className="admin-panel-icon"><SlidersHorizontal /></span><div><h3>Paramètres de la plateforme</h3><p>Limites globales et règles de fonctionnement.</p></div></div>
            <form onSubmit={settings} className="admin-settings-grid">
              <label>QUOTA MÉDIAS (GO)<input name="storage" type="number" step="0.1" min="0.1" max={d.hardLimits.storage / 1e9} defaultValue={d.settings.storageLimit / 1e9} /></label>
              <label>TAILLE MAX. PAR FICHIER (MO)<input name="file" type="number" min="1" max={d.hardLimits.file / 1e6} defaultValue={d.settings.maxFileSize / 1e6} /></label>
              <label>MESSAGES / MINUTE / MEMBRE<input name="rate" type="number" min="20" max="600" defaultValue={d.settings.messagesPerMinute} /></label>
              <label>EXTENSIONS DÉSACTIVÉES<input name="types" defaultValue={d.settings.disabledTypes.join(', ')} placeholder="ex. mp4, pdf" /></label>
              <label className="check admin-toggle"><input name="nick" type="checkbox" defaultChecked={d.settings.allowNicknameChange} />Autoriser les membres à changer de surnom</label>
              <button className="primary admin-primary">Enregistrer les paramètres <span><ArrowUpRight /></span></button>
            </form>
          </section>}
          <section className="admin-panel">
            <div className="admin-panel-heading"><span className="admin-panel-icon"><FileText /></span><div><h3>Fichiers partagés</h3><p>Les fichiers les plus volumineux en premier. Les médias privés sont exclus.</p></div></div>
            <div className="admin-record-list">
              {d.files.map((f: any) => <div key={f.id} className="admin-record"><span className="admin-record-symbol"><FileText /></span><span className="grow"><b>{f.filename}</b><small>{f.author} · {size(f.size)}</small></span>{can.delete_any && <button type="button" className="admin-record-action danger" onClick={() => confirm('Supprimer ce fichier ?') && act(api(`/admin/files/${f.id}`, 'DELETE'))}>Supprimer</button>}</div>)}
              {!d.files.length && <p className="admin-empty">Aucun fichier partagé pour le moment.</p>}
            </div>
          </section>
          {me.role === 'owner' && <a className="admin-export" href="/api/admin/export"><span><Download /></span><div><b>Exporter les données du groupe</b><small>Fichier JSON · les messages privés sont exclus</small></div><span><ArrowUpRight /></span></a>}
        </>}

        {tab === 'Activité' && <>
          <div className="admin-activity-stats">
            <article><small>MEMBRES EN LIGNE</small><b>{online}</b><span>Présence actuelle</span></article>
            <article><small>MESSAGES EN 24 H</small><b>{d.stats.messages24h}</b><span>{d.stats.messages} messages au total</span></article>
            <article><small>ERREURS SIGNALÉES</small><b>{d.errors.length}</b><span>Depuis le démarrage</span></article>
          </div>
          <section className="admin-panel">
            <div className="admin-panel-heading"><span className="admin-panel-icon admin-alert-icon"><Flag /></span><div><h3>Signalements en attente</h3><p>Les messages privés ne sont pas exposés dans cette vue.</p></div><span className="admin-panel-count">{pendingReports}</span></div>
            <div className="admin-report-list">
              {d.reports.map((r: any) => <article key={r.id} className="admin-report"><div className="admin-report-mark">!</div><div className="grow"><b>{r.reporter} <span>signale</span> {r.author}</b><p>{r.reason}</p><small>{r.excerpt || 'Contenu non affiché'} · {dateLabel(r.created_at)}</small></div><button type="button" onClick={() => act(api(`/admin/reports/${r.id}/resolve`, 'POST', {}))}>Marquer traité</button></article>)}
              {!d.reports.length && <p className="admin-empty">Aucun signalement en attente. Tout est calme.</p>}
            </div>
          </section>
          <div className="admin-activity-columns">
            <section className="admin-panel">
              <div className="admin-panel-heading"><span className="admin-panel-icon"><ActivityIcon /></span><div><h3>Journal technique</h3><p>Événements recensés par le serveur.</p></div></div>
              <div className="admin-timeline">
                {d.errors.map((e: any, i: number) => <div key={i} className="admin-timeline-item"><i className="is-error" /><div><b>{e.what}</b><small>{e.at}</small></div></div>)}
                {!d.errors.length && <p className="admin-empty">Aucune erreur depuis le démarrage.</p>}
              </div>
            </section>
            <section className="admin-panel">
              <div className="admin-panel-heading"><span className="admin-panel-icon"><Clock3 /></span><div><h3>Journal d’audit</h3><p>Actions effectuées dans l’administration.</p></div></div>
              <div className="admin-timeline">
                {d.logs.map((l: any, i: number) => <div key={i} className="admin-timeline-item"><i /><div><b>{l.action}</b><small>{dateLabel(l.created_at)} · {l.actor || 'Système'}</small></div></div>)}
                {!d.logs.length && <p className="admin-empty">Aucune action enregistrée.</p>}
              </div>
            </section>
          </div>
        </>}
      </div>
    </Modal>
  );
}
