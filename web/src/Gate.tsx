import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';
import { InstallGuide } from './ui';

const DEFAULT_GROUP_NAME = 'CRΛZYメGΛNG';

export default function Gate({ onDone }: { onDone: () => void }) {
  const [invite, setInvite] = useState(() => new URLSearchParams(location.hash.slice(1)).get('invite') || '');
  const [mode, setMode] = useState<'login' | 'invite' | 'setup'>(invite ? 'invite' : 'login');
  const [info, setInfo] = useState<{ reset: boolean; nickname: string | null }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [groupName, setGroupName] = useState(DEFAULT_GROUP_NAME);

  useEffect(() => {
    api<{ needsOwner: boolean; groupName?: string }>('/status').then((s) => {
      if (s.needsOwner) setMode('setup');
      if (s.groupName) setGroupName(s.groupName);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (mode === 'invite' && invite.length > 20) api('/invite/check', 'POST', { token: invite }).then(setInfo).catch((e) => setError(e.message));
  }, [mode]); // eslint-disable-line

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setError('');
    if (mode !== 'login' && f.secret !== f.confirm) return setError('Les deux secrets ne sont pas identiques.');
    setBusy(true);
    try {
      if (mode === 'login') await api('/login', 'POST', { nickname: f.nickname, secret: f.secret });
      else if (mode === 'setup') await api('/setup', 'POST', { token: f.token, nickname: f.nickname, secret: f.secret });
      else await api('/invite/accept', 'POST', { token: invite.replace(/^.*#invite=/, ''), nickname: info?.reset ? undefined : f.nickname, secret: f.secret });
      history.replaceState(null, '', '/');
      onDone();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <main className="gate">
      <div className="rings" aria-hidden />
      <img src="/logo.svg" alt="Emblème CG" width="132" height="132" />
      <h1 className="gate-wordmark"><span>{groupName}</span></h1>
      <p className="muted">One gang • One family • Crazy vibes</p>
      <form className="panel" onSubmit={submit}>
        <h2>{mode === 'login' ? 'Accès membre' : mode === 'setup' ? 'Créer le propriétaire' : info?.reset ? `Nouveau secret pour ${info.nickname}` : 'Rejoindre le gang'}</h2>
        {mode === 'setup' && <label>Code de création (OWNER_SETUP_TOKEN)<input name="token" type="password" required autoComplete="off" /></label>}
        {mode === 'invite' && !info && <label>Lien ou code d’invitation<input value={invite} onChange={(e) => setInvite(e.target.value.replace(/^.*#invite=/, ''))} required /></label>}
        {!(mode === 'invite' && info?.reset) && <label>Surnom<input name="nickname" required minLength={2} maxLength={24} autoComplete="username" autoCapitalize="none" /></label>}
        <label>Secret personnel<input name="secret" type="password" required minLength={mode === 'login' ? 1 : 8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        {mode !== 'login' && <label>Confirme le secret<input name="confirm" type="password" required autoComplete="new-password" /></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Vérification…' : mode === 'login' ? 'Entrer' : 'Valider'}</button>
        {mode === 'login' && <button type="button" className="link" onClick={() => { setMode('invite'); setError(''); }}>J’ai une invitation</button>}
        {mode === 'invite' && <button type="button" className="link" onClick={() => { setMode('login'); setError(''); }}>J’ai déjà un compte</button>}
      </form>
      <details><summary>Installer l’application</summary><InstallGuide /></details>
      <p className="muted small">Espace privé sur invitation. Sans chiffrement de bout en bout : le serveur et ses administrateurs techniques peuvent traiter les messages.</p>
    </main>
  );
}
