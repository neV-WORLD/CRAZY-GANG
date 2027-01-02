import { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, RotateCcw, Users, X } from 'lucide-react';
import { api, upload } from './api';
import type { Boot, Me, Room } from './types';

type AccessRequest = { id: string; nickname: string; contact: string; reason: string; createdAt: string };
type BackgroundPosition = 'center' | 'top' | 'bottom' | 'left' | 'right' | 'top left' | 'top right' | 'bottom left' | 'bottom right';
type BackgroundSize = 'cover' | 'contain';
type WallpaperDraft = { file: File; url: string };

const POSITIONS: BackgroundPosition[] = ['center', 'top', 'bottom', 'left', 'right', 'top left', 'top right', 'bottom left', 'bottom right'];
const POSITION_LABELS: Record<BackgroundPosition, string> = {
  center: 'Centre', top: 'Haut', bottom: 'Bas', left: 'Gauche', right: 'Droite',
  'top left': 'Haut gauche', 'top right': 'Haut droite',
  'bottom left': 'Bas gauche', 'bottom right': 'Bas droite',
};

export default function AdminCommunity({ me }: { me: Me }) {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [drafts, setDrafts] = useState<Record<string, WallpaperDraft>>({});
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const [options, setOptions] = useState<Record<string, { position: BackgroundPosition; size: BackgroundSize }>>({});
  const canRooms = me.role !== 'member' && !!me.permissions.manage_rooms;
  const canMembers = me.role !== 'member' && !!me.permissions.manage_members;

  async function load() {
    const b = await api<Boot>('/bootstrap');
    setBoot(b);
    setOptions((current) => {
      const next = { ...current };
      next.global = {
        position: (b.appearance?.globalBackgroundPosition || 'center') as BackgroundPosition,
        size: b.appearance?.globalBackgroundSize || 'cover',
      };
      for (const room of b.rooms) {
        next[room.id] = {
          position: (room.backgroundPosition || b.appearance?.globalBackgroundPosition || 'center') as BackgroundPosition,
          size: room.backgroundSize || b.appearance?.globalBackgroundSize || 'cover',
        };
      }
      return next;
    });
    if (canMembers) {
      const r = await api<{ requests: AccessRequest[] }>('/admin/access-requests');
      setRequests(r.requests);
    }
  }
  useEffect(() => { void load().catch((e) => setError((e as Error).message)); }, []);

  useEffect(() => () => {
    for (const draft of Object.values(draftsRef.current)) URL.revokeObjectURL(draft.url);
  }, []);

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

  function keyOf(room: Room | null) { return room?.id || 'global'; }
  function chooseBackground(room: Room | null, file?: File) {
    if (!file) return;
    const key = keyOf(room);
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setError('Formats acceptés : JPG, PNG, WEBP ou GIF.');
      return;
    }
    if (file.size > 8e6) { setError('8 Mo maximum.'); return; }
    setError(''); setNotice('');
    setDrafts((previous) => {
      const old = previous[key];
      if (old) URL.revokeObjectURL(old.url);
      return { ...previous, [key]: { file, url: URL.createObjectURL(file) } };
    });
  }

  function changeOption(room: Room | null, field: 'position' | 'size', value: string) {
    const key = keyOf(room);
    setOptions((current) => ({
      ...current,
      [key]: {
        position: field === 'position' ? value as BackgroundPosition : current[key]?.position || 'center',
        size: field === 'size' ? value as BackgroundSize : current[key]?.size || 'cover',
      },
    }));
  }

  async function applyBackground(room: Room | null, attachmentId: string | null) {
    const key = keyOf(room);
    const draft = drafts[key];
    if (!attachmentId && !draft) return;
    if (!me.limits.media) { setError('Le stockage des médias n’est pas disponible.'); return; }
    setBusy(key); setError(''); setNotice('');
    try {
      let imageId = attachmentId;
      if (draft) {
        const image = await upload(draft.file, draft.file.name, { purpose: 'background' }, () => {});
        imageId = image.id;
      }
      const option = options[key] || { position: 'center', size: 'cover' };
      await api(room ? `/admin/appearance/rooms/${room.id}` : '/admin/appearance/global', 'PATCH', {
        attachmentId: imageId, position: option.position, size: option.size,
      });
      if (draft) {
        URL.revokeObjectURL(draft.url);
        setDrafts((previous) => { const next = { ...previous }; delete next[key]; return next; });
      }
      setNotice(room ? `Fond appliqué à « ${room.name} ».` : 'Fond général appliqué.');
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }

  function cancelPreview(room: Room | null) {
    const key = keyOf(room), draft = drafts[key];
    if (draft) URL.revokeObjectURL(draft.url);
    setDrafts((previous) => { const next = { ...previous }; delete next[key]; return next; });
  }

  async function resetBackground(room: Room | null) {
    const key = keyOf(room); setBusy(key); setError('');
    try {
      await api(room ? `/admin/appearance/rooms/${room.id}` : '/admin/appearance/global', 'PATCH', { attachmentId: null });
      cancelPreview(room);
      setNotice(room ? 'Le fond personnalisé a été retiré.' : 'Le fond d’origine est rétabli.');
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }

  const wallpaper = (room: Room | null, attachmentId: string | null) => {
    const key = keyOf(room);
    const draft = drafts[key];
    const inheritedBackgroundId = room && !attachmentId ? boot?.appearance?.globalBackgroundId || null : null;
    const previewId = attachmentId || inheritedBackgroundId;
    const option = options[key] || {
      position: (room?.backgroundPosition || boot?.appearance?.globalBackgroundPosition || 'center') as BackgroundPosition,
      size: room?.backgroundSize || boot?.appearance?.globalBackgroundSize || 'cover',
    };
    const originalPosition = (room?.backgroundPosition || boot?.appearance?.globalBackgroundPosition || 'center') as BackgroundPosition;
    const originalSize = room?.backgroundSize || boot?.appearance?.globalBackgroundSize || 'cover';
    const hasCropChanges = !!attachmentId && (option.position !== originalPosition || option.size !== originalSize);
    return (
      <article className="admin-panel admin-wallpaper-card" key={key}>
        <div className="admin-panel-heading"><span className="admin-panel-icon"><ImagePlus /></span><div>
          <h3>{room ? room.name : 'Fond général'}</h3>
          <p>{room ? 'Fond propre à cette discussion. Sans image, le fond général est utilisé.' : 'Fond par défaut dans toute l’application.'}</p>
        </div></div>
        {(draft || previewId) && <div className="admin-wallpaper-preview-frame">
          <img className="admin-wallpaper-preview" src={draft?.url || `/api/files/${previewId}`} alt="Aperçu du fond" style={{ objectFit: option.size, objectPosition: option.position }} />
          <span>{draft ? 'APERÇU NON PUBLIÉ' : attachmentId ? 'FOND ACTUEL' : 'FOND GÉNÉRAL HÉRITÉ'}</span>
        </div>}
        <div className="admin-wallpaper-options">
          <label>CADRAGE
            <select value={option.size} onChange={(e) => changeOption(room, 'size', e.target.value)}>
              <option value="cover">Remplir l’espace</option>
              <option value="contain">Afficher l’image entière</option>
            </select>
          </label>
          <label>POSITION
            <select value={option.position} onChange={(e) => changeOption(room, 'position', e.target.value)}>
              {POSITIONS.map((position) => <option key={position} value={position}>{POSITION_LABELS[position]}</option>)}
            </select>
          </label>
        </div>
        <div className="admin-wallpaper-actions">
          <label className="primary admin-wallpaper-select">{draft ? 'Choisir une autre image' : 'Importer une image'}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={!!busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) chooseBackground(room, file); e.currentTarget.value = ''; }} />
          </label>
          {draft && <button type="button" className="primary" disabled={!!busy} onClick={() => void applyBackground(room, attachmentId)}>{busy === key ? 'Application…' : 'Appliquer ce fond'}</button>}
          {draft && <button type="button" disabled={!!busy} onClick={() => cancelPreview(room)}>Annuler l’aperçu</button>}
          {!draft && hasCropChanges && <button type="button" className="primary" disabled={!!busy} onClick={() => void applyBackground(room, attachmentId)}>Enregistrer le cadrage</button>}
          {(attachmentId || draft) && <button type="button" onClick={() => void resetBackground(room)} disabled={!!busy}><RotateCcw /> Rétablir le fond par défaut</button>}
        </div>
      </article>
    );
  };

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
        <div className="admin-section-heading"><div><span>IDENTITÉ VISUELLE</span><h2>Arrière-plans</h2><p>Prévisualise les images, ajuste leur cadrage et choisis leur position avant de les appliquer.</p></div></div>
        {wallpaper(null, boot?.appearance?.globalBackgroundId || null)}
        {boot?.rooms.filter((r) => r.kind !== 'dm').map((room) => wallpaper(room, room.backgroundId || null))}
        {!me.limits.media && <p className="admin-empty">Le stockage d’images n’est pas configuré sur ce serveur.</p>}
      </section>}
      {!canMembers && !canRooms && <p className="admin-empty">Aucune permission de gestion communautaire n’est accordée à ce compte.</p>}
    </div>
  );
}
