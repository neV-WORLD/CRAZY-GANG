import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { api } from './api';
import { Avatar } from './ui';

type PublicProfile = {
  id: string; nickname: string; status: string; bio: string; color: string;
  avatar: string | null; role: string; joinedAt: string; online: boolean; isSelf: boolean;
};

const roleName = (role: string) => role === 'owner' ? 'Propriétaire' : role === 'admin' ? 'Administrateur' : 'Membre';

export default function MemberProfile({ memberId, onClose, onMessage }: {
  memberId: string; onClose: () => void; onMessage?: () => void;
}) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<PublicProfile>(`/members/${memberId}/profile`).then((p) => { if (active) setProfile(p); })
      .catch((e) => { if (active) setError((e as Error).message); });
    return () => { active = false; };
  }, [memberId]);

  return (
    <>
      <div className="veil member-profile-veil" onClick={onClose}>
        <section className="panel modal member-profile-modal" role="dialog" aria-modal="true" aria-label="Profil du membre" onClick={(e) => e.stopPropagation()}>
          <header>
            <h2>Profil du membre</h2>
            <button type="button" onClick={onClose} aria-label="Fermer"><X /></button>
          </header>
          <div className="scroll member-profile-scroll">
            {!profile && !error && <div className="member-profile-loading"><span className="skeleton" /><b>Chargement du profil…</b></div>}
            {error && <p className="error" role="alert">{error}</p>}
            {profile && <div className="member-profile">
              <section className="member-profile-hero" style={{ borderColor: `${profile.color}66` }}>
                <div className="member-profile-avatar">
                  {profile.avatar ? <img src={`/api/files/${profile.avatar}`} alt={`Photo de ${profile.nickname}`} /> : <Avatar m={profile} size={88} />}
                  {profile.online && <i aria-label="En ligne" />}
                </div>
                <div className="member-profile-identity">
                  <span className="member-profile-eyebrow">{roleName(profile.role)} · CRAZY GANG</span>
                  <h2>{profile.nickname}</h2>
                  <p>{profile.status || (profile.online ? 'En ligne' : 'Hors ligne')}</p>
                  <span className={profile.online ? 'member-profile-presence on' : 'member-profile-presence'}><i />{profile.online ? 'EN LIGNE' : 'HORS LIGNE'}</span>
                </div>
              </section>
              <section className="member-profile-about">
                <span>À PROPOS</span>
                <p>{profile.bio || 'Ce membre n’a pas encore ajouté de présentation.'}</p>
              </section>
              <div className="member-profile-footer">
                <small>Membre depuis le {new Date(profile.joinedAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}</small>
              </div>
            </div>}
          </div>
        </section>
      </div>
      {profile && !profile.isSelf && onMessage && createPortal(
        <button className="primary member-profile-message-fixed" type="button" onClick={onMessage}>Envoyer un message</button>,
        document.body,
      )}
    </>
  );
}
