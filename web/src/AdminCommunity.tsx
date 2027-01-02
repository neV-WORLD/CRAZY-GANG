import { useEffect, useState } from 'react';
import { Check, ImagePlus, RotateCcw, ShieldCheck, Users, X } from 'lucide-react';
import { api, upload } from './api';
import type { Boot, Me, Room } from './types';

type AccessRequest = { id: string; nickname: string; contact: string; reason: string; createdAt: string };

export default function AdminCommunity({ me }: { me: Me }) {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const canRooms = !!me.permissions.manage_rooms;
  const canMembers = !!me.permissions.manage_members;

  async function load() {
    const b = await api<Boot>('/bootstrap');
    setBoot(b);
    if (canMembers) {
      const r = await api<{ requests: AccessRequest[] }>('/admin/access-requests');
      setRequests(r.requests);
    }
  }
  useEffect(() => { void load().catch((e) => setError((e as Error).message)); }, []);

  async function decision(id: string, decision: 'approve' | 'reject') {
    setBusy(id); setError(''); setNotice('');
    try {
      const result = await api<{ path?: string; nickname?: string }>(`/admin/access-requests/${id}/decision`, 'POST', { decision });
      if (decision === 'approve' && result.path) {
        const invitation = location.origin + result.path;
        try { await navigator.clipboard.writeText(invitation); setNotice(`Invitation créée pour ${result.nickname || 'le membre'} et copiée dans le presse-papiers.`); }
        catch { setNotice(`Invitation créée pour ${result.nickname || 'le membre'} : ${invitation}`); }
      } else setNotice('Demande refusée.');
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }

  async function setBackground(room: Room | null, file?: File) {
    if (!file) return;
    if (!me.limits.media) { setError('Le stockage des médias n’est pas disponible.'); return; }
    setBusy(room?.id || 'global'); setError(''); setNotice('');
    try {
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('Formats acceptés : JPG, PNG, WEBP ou GIF.');
      if (file.size > 8e6) throw new Error('8 Mo maximum.');
      const a = await upload(file, file.name, { purpose: 'background' }, () => {});
      await api(room ? `/admin/appearance/rooms/${room.id}` : '/admin/appearance/global', 'PATCH', { attachmentId: a.id });
      setNotice(room ? `Fond mis à jour pour « ${room.name} ».` : 'Fond général mis à jour.');
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }

  async function resetBackground(room: Room | null) {
    const key = room?.id || 'global'; setBusy(key); setError('');
    try {
      await api(room ? `/admin/appearance/rooms/${room.id}` : '/admin/appearance/global', 'PATCH', { attachmentId: null });
      setNotice(room ? 'Le fond personnalisé a été retiré.' : 'Le fond d’origine est rétabli.');
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }

  const wallpaper = (room: Room | null, attachmentId: string | null) => (
    <article className="admin-panel admin-wallpaper-card" key={room?.id || 'global'}>
      <div className="admin-panel-heading"><span className="admin-panel-icon"><ImagePlus /></span><div>
        <h3>{room ? room.name : 'Fond général'}</h3>
        <p>{room ? 'Fond appliqué uniquement dans cette discussion.' : 'Fond par défaut dans toute l’application.'}</p>
      </div></div>
      {attachmentId && <img className="admin-wallpaper-preview" src={`/api/files/${attachmentId}`} alt="Aperçu du fond actuel" />}
      <div className="admin-wallpaper-actions">
        <label className="primary admin-wallpaper-select">{busy === (room?.id || 'global') ? 'Envoi…' : 'Importer une image'}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void setBackground(room, f); e.currentTarget.value = ''; }} />
        </label>
        {attachmentId && <button type="button" onClick={() => void resetBackground(room)} disabled={!!busy}><RotateCcw /> Rétablir le fond par défaut</button>}
      </div>
    </article>
  );

  return (
    <div className="admin-community">
      {notice && <div className="admin-notice" role="status"><Check /><p>{notice}</p><button type="button" aria-label="Masquer" onClick={() => setNotice('')}><X /></button></div>}
      {error && <p className="error" role="alert">{error}</p>}
      {canMembers && <section className="admin-panel">
        <div className="admin-panel-heading"><span className="admin-panel-icon"><Users /></span><div><h3>Demandes d’admission</h3><p>Chaque approbation crée une invitation personnelle à usage unique, valable 72 heures.</p></div></div>
        {requests.map((request) => <article className="admin-access-request" key={request.id}>
          <div><b>{request.nickname}</b><small>{new Date(request.createdAt).toLocaleString('fr-FR')}</small>
            <p>{request.reason}</p>{request.contact && <small>Contact fourni : {request.contact}</small>}</div>
          <div className="admin-access-actions">
            <button className="primary" type="button" disabled={!!busy} onClick={() => void decision(request.id, 'approve')}>Accepter</button>
            <button type="button" disabled={!!busy} onClick={() => void decision(request.id, 'reject')}>Refuser</button>
          </div>
        </article>)}
        {!requests.length && <p className="admin-empty">Aucune demande en attente.</p>}
      </section>}

      {canRooms && <section className="admin-community-wallpapers">
        <div className="admin-section-heading"><div><span>IDENTITÉ VISUELLE</span><h2>Arrière-plans</h2><p>Le fond général reste le fond d’origine tant qu’aucune image n’est choisie. Un salon peut ensuite avoir son propre fond.</p></div></div>
        {wallpaper(null, boot?.appearance?.globalBackgroundId || null)}
        {boot?.rooms.filter((r) => r.kind !== 'dm').map((room) => wallpaper(room, room.backgroundId || null))}
        {!me.limits.media && <p className="admin-empty">Le stockage d’images n’est pas configuré sur ce serveur.</p>}
      </section>}
      {!canMembers && !canRooms && <p className="admin-empty">Aucune permission de gestion communautaire n’est accordée à ce compte.</p>}
    </div>
  );
}
