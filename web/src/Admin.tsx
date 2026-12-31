import { useEffect, useState, type FormEvent } from 'react';
import { api, upload } from './api';
import { Modal, size } from './ui';
import { PERMISSIONS } from '../../server/shared';
import type { Me } from './types';

export default function Admin({ me, onClose }: { me: Me; onClose: () => void }) {
  const [tab, setTab] = useState('Membres');
  const [d, setD] = useState<any>();
  const [msg, setMsg] = useState('');
  const [link, setLink] = useState('');
  const load = () => api('/admin/overview').then(setD).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);
  const act = (p: Promise<unknown>) => p.then(() => { setMsg('Fait.'); load(); }).catch((e) => setMsg(e.message));
  const invite = (body: object) => api('/admin/invitations', 'POST', body).then((r) => { setLink(location.origin + r.path); load(); }).catch((e) => setMsg(e.message));
  const can = me.permissions;
  if (!d) return <Modal title="Administration" onClose={onClose}><p>{msg || 'Chargement…'}</p></Modal>;
  const rank = (r: string) => (r === 'owner' ? 3 : r === 'admin' ? 2 : 1);
  const ratio = d.usage.bytes / d.settings.storageLimit;
  function settings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    act(api('/admin/settings', 'PATCH', {
      storageLimit: Math.round(Number(f.get('storage')) * 1e9), maxFileSize: Math.round(Number(f.get('file')) * 1e6),
      messagesPerMinute: Number(f.get('rate')), allowNicknameChange: f.get('nick') === 'on',
      disabledTypes: String(f.get('types')).split(/[\s,.]+/).filter(Boolean),
    }));
  }
  return (
    <Modal title="Centre d’administration" onClose={onClose}>
      <div className="tabs">{['Membres', 'Salons', 'Stockage', 'Activité'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      {msg && <p className="note" role="status">{msg}</p>}
      {ratio >= 0.7 && <p className="error">Stockage à {Math.round(ratio * 100)} % {ratio >= 0.85 ? ': libère de la place rapidement.' : '.'}</p>}
      {tab === 'Membres' && <>
        {can.manage_members && <form className="line" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); invite({ label: f.get('label'), hours: Number(f.get('hours')) }); }}>
          <input name="label" placeholder="Pour qui ?" aria-label="Libellé de l’invitation" />
          <select name="hours" aria-label="Durée"><option value="24">24 h</option><option value="72">3 jours</option><option value="168">7 jours</option></select>
          <button className="primary">Créer une invitation</button>
        </form>}
        {link && <div className="invite"><p>Lien à usage unique (affiché une seule fois) :</p><input readOnly value={link} data-testid="invite-link" onFocus={(e) => e.target.select()} />
          <button onClick={() => navigator.clipboard.writeText(link).then(() => setMsg('Lien copié.'))}>Copier</button></div>}
        {d.members.map((m: any) => {
          const editable = can.manage_members && m.id !== me.id && rank(me.role) > rank(m.role);
          const patch = (body: object) => act(api(`/admin/members/${m.id}`, 'PATCH', body));
          return (
            <details key={m.id} className="member">
              <summary><b>{m.nickname}</b> <small>{m.role} · {m.status} · {m.sessions} session(s)</small></summary>
              {!editable ? <p className="muted">Protégé par la hiérarchie.</p> : <>
                <div className="line">
                  {m.status === 'active' ? <button onClick={() => patch({ status: 'suspended' })}>Suspendre</button> : <button onClick={() => patch({ status: 'active' })}>Réactiver</button>}
                  {m.status !== 'removed' && <button className="danger" onClick={() => confirm(`Retirer ${m.nickname} du groupe ?`) && patch({ status: 'removed' })}>Retirer</button>}
                  <button onClick={() => act(api(`/admin/members/${m.id}/sessions`, 'DELETE'))}>Couper les sessions</button>
                  <button onClick={() => invite({ userId: m.id, hours: 24 })}>Réinitialiser l’accès</button>
                  {me.role === 'owner' && <button onClick={() => patch({ role: m.role === 'admin' ? 'member' : 'admin' })}>{m.role === 'admin' ? 'Rétrograder' : 'Nommer admin'}</button>}
                </div>
                <div className="perms">{Object.entries(PERMISSIONS).map(([k, label]) => <label key={k} className="check"><input type="checkbox" checked={m.permissions[k]} onChange={(e) => patch({ permissions: { [k]: e.target.checked } })} />{label}</label>)}</div>
              </>}
            </details>
          );
        })}
        <h3>Invitations</h3>
        {d.invitations.map((i: any) => <div key={i.id} className="line"><span className="grow">{i.resetFor ? `Réinitialisation de ${i.resetFor}` : i.label || 'Invitation'} <small>{i.state}</small></span>
          {i.state === 'active' && can.manage_members && <button onClick={() => act(api(`/admin/invitations/${i.id}`, 'DELETE'))}>Révoquer</button>}</div>)}
      </>}
      {tab === 'Salons' && (can.manage_rooms ? <>
        {d.rooms.filter((r: any) => r.kind === 'theme').map((r: any) => <div key={r.id} className="line"><span className="grow">{r.emoji} {r.name}</span>
          <button onClick={() => { const name = prompt('Nouveau nom', r.name); if (name) act(api(`/admin/rooms/${r.id}`, 'PATCH', { name })); }}>Renommer</button>
          <button aria-label={`${r.enabled ? 'Fermer' : 'Ouvrir'} ${r.name}`} className={r.enabled ? '' : 'primary'} onClick={() => act(api(`/admin/rooms/${r.id}`, 'PATCH', { enabled: !r.enabled }))}>{r.enabled ? 'Fermer' : 'Ouvrir'}</button></div>)}
        <form className="line" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); e.currentTarget.reset(); act(api('/admin/rooms', 'POST', { name: f.get('name') })); }}><input name="name" placeholder="Nouveau salon" required aria-label="Nom du salon" /><button>Ajouter</button></form>
        {me.limits.media && <label>Ajouter un sticker du groupe (image dont vous avez les droits, 2 Mo max)
          <input type="file" accept=".jpg,.jpeg,.png,.webp,.gif" onChange={(e) => { const f = e.target.files?.[0]; if (f) act(upload(f, f.name, { purpose: 'sticker' }, () => {})); }} /></label>}
      </> : <p className="muted">Droit « Gérer les salons » requis.</p>)}
      {tab === 'Stockage' && <>
        <p>{size(d.usage.bytes)} sur {size(d.settings.storageLimit)} · {d.usage.files} fichier(s)</p><progress value={ratio} max={1} />
        <p className="muted">Base de données : {size(d.stats.dbBytes)} (Supabase Free : 500 Mo).</p>
        {me.role === 'owner' && <form onSubmit={settings}>
          <label>Quota médias (Go, max {d.hardLimits.storage / 1e9})<input name="storage" type="number" step="0.1" min="0.1" max={d.hardLimits.storage / 1e9} defaultValue={d.settings.storageLimit / 1e9} /></label>
          <label>Taille max par fichier (Mo, max {d.hardLimits.file / 1e6})<input name="file" type="number" min="1" max={d.hardLimits.file / 1e6} defaultValue={d.settings.maxFileSize / 1e6} /></label>
          <label>Messages par minute et par membre<input name="rate" type="number" min="20" max="600" defaultValue={d.settings.messagesPerMinute} /></label>
          <label>Extensions désactivées<input name="types" defaultValue={d.settings.disabledTypes.join(', ')} placeholder="ex. mp4, pdf" /></label>
          <label className="check"><input name="nick" type="checkbox" defaultChecked={d.settings.allowNicknameChange} />Les membres peuvent changer de surnom</label>
          <button className="primary">Enregistrer</button>
        </form>}
        {d.files.map((f: any) => <div key={f.id} className="line"><span className="grow">{f.filename} <small>{f.author} · {size(f.size)}</small></span>
          {can.delete_any && <button onClick={() => confirm('Supprimer ce fichier ?') && act(api(`/admin/files/${f.id}`, 'DELETE'))}>Supprimer</button>}</div>)}
        {me.role === 'owner' && <a className="dl" href="/api/admin/export">⬇️ Exporter les données du groupe (sans les messages privés)</a>}
      </>}
      {tab === 'Activité' && <>
        <p>{d.online} en ligne · {d.stats.messages} messages ({d.stats.messages24h} sur 24 h)</p>
        <h3>Signalements</h3>
        {d.reports.map((r: any) => <div key={r.id} className="line"><span className="grow"><b>{r.reporter}</b> signale un message de {r.author} : {r.reason}<small>{r.excerpt || 'contenu non affiché'}</small></span><button onClick={() => act(api(`/admin/reports/${r.id}/resolve`, 'POST', {}))}>Traité</button></div>)}
        {!d.reports.length && <p className="muted">Aucun.</p>}
        <h3>Erreurs techniques</h3>
        {d.errors.map((e: any, i: number) => <div key={i} className="line"><small>{e.at} — {e.what}</small></div>)}
        {!d.errors.length && <p className="muted">Aucune depuis le démarrage.</p>}
        <h3>Journal d’audit</h3>
        {d.logs.map((l: any, i: number) => <div key={i} className="line"><small>{new Date(l.created_at).toLocaleString('fr')} · {l.actor} · {l.action}</small></div>)}
      </>}
    </Modal>
  );
}
