import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';
import { InstallGuide } from './ui';

const DEFAULT_GROUP_NAME = 'CRΛZYメGΛNG';

export default function Gate({ onDone }: { onDone: () => void }) {
  const [invite, setInvite] = useState(() => new URLSearchParams(location.hash.slice(1)).get('invite') || '');
  const [mode, setMode] = useState<'login' | 'invite' | 'setup' | 'request'>(invite ? 'invite' : 'login');
  const [requestSent, setRequestSent] = useState(false);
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
    if (mode !== 'invite' || invite.length <= 20) return;
    let active = true;
    setInfo(undefined);
    const timer = window.setTimeout(() => {
      api('/invite/check', 'POST', { token: invite })
        .then((result) => { if (active) { setInfo(result); setError(''); } })
        .catch((e) => { if (active) setError(e.message); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [mode, invite]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setError('');
    if (mode === 'request') {
      setBusy(true);
      try { await api('/access-requests', 'POST', { nickname: f.nickname, contact: f.contact || '', reason: f.reason }); setRequestSent(true); setError(''); }
      catch (err: any) { setError(err.message); }
      finally { setBusy(false); }
      return;
    }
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
        <h2>{mode === 'login' ? 'Accès membre' : mode === 'setup' ? 'Créer le propriétaire' : mode === 'request' ? 'Demander un accès' : info?.reset ? `Nouveau secret pour ${info.nickname}` : 'Rejoindre le gang'}</h2>
        {mode === 'request' && requestSent && <div className="gate-request-success" role="status"><b>Demande transmise.</b><span>L’administration examinera ta demande. Une invitation sera nécessaire pour rejoindre le Gang.</span><button type="button" className="link" onClick={() => { setMode('login'); setRequestSent(false); }}>Retour à la connexion</button></div>}
        {mode === 'setup' && <label>Code de création (OWNER_SETUP_TOKEN)<input name="token" type="password" required autoComplete="off" /></label>}
        {mode === 'request' && !requestSent && <><label>TON PSEUDONYME<input name="nickname" required minLength={2} maxLength={24} autoComplete="nickname" /></label><label>CONTACT (FACULTATIF)<input name="contact" maxLength={100} placeholder="Un moyen de te recontacter" /></label><label>POURQUOI REJOINDRE LE GANG ?<textarea name="reason" required minLength={10} maxLength={500} rows={4} placeholder="Présente brièvement ta demande…" /></label></>}
        {mode === 'invite' && !info && <label>Lien ou code d’invitation<input value={invite} onChange={(e) => setInvite(e.target.value.replace(/^.*#invite=/, ''))} required /></label>}
        {mode !== 'request' && !(mode === 'invite' && info?.reset) && <label>Surnom<input key={mode === 'invite' && info?.nickname && !info.reset ? info.nickname : 'nickname'} name="nickname" required minLength={2} maxLength={48} autoComplete="username" autoCapitalize="none" defaultValue={mode === 'invite' && info?.nickname && !info.reset ? info.nickname : undefined} readOnly={mode === 'invite' && !!info?.nickname && !info.reset} /></label>}
        {mode !== 'request' && <><label>Secret personnel<input name="secret" type="password" required minLength={mode === 'login' ? 1 : 8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        {mode !== 'login' && <label>Confirme le secret<input name="confirm" type="password" required autoComplete="new-password" /></label>}</>}
        {error && <p className="error" role="alert">{error}</p>}
        {mode !== 'request' || !requestSent ? <button className="primary" disabled={busy || (mode === 'request' && requestSent)}>{busy ? 'Vérification…' : mode === 'login' ? 'Entrer' : mode === 'request' ? 'Envoyer ma demande' : 'Valider'}</button> : null}
        {mode === 'login' && <><button type="button" className="link" onClick={() => { setMode('invite'); setError(''); }}>J’ai une invitation</button><button type="button" className="link" onClick={() => { setMode('request'); setError(''); setRequestSent(false); }}>Je souhaite rejoindre le Gang</button></>}
        {(mode === 'invite' || mode === 'request') && <button type="button" className="link" onClick={() => { setMode('login'); setError(''); setRequestSent(false); }}>Retour à la connexion</button>}
      </form>
      <details><summary>Installer l’application</summary><InstallGuide /></details>
      <p className="muted small">Espace privé sur invitation. Sans chiffrement de bout en bout : le serveur et ses administrateurs techniques peuvent traiter les messages.</p>
    </main>
  );
}
