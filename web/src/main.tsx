import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState } from 'react';
import { api, setCsrf, ApiError } from './api';
import Gate from './Gate';
import Chat from './Chat';
import type { Me } from './types';
import './style.css';
import './apple.css';

function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [waking, setWaking] = useState(false);
  const load = useCallback(async () => {
    try { const m = await api<Me>('/me'); setCsrf(m.csrf); setMe(m); setWaking(false); }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) { setMe(null); setWaking(false); }
      else { setWaking(true); setTimeout(load, 4000); }
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    document.documentElement.dataset.theme = me?.prefs.theme || 'holo';
    document.documentElement.classList.toggle('calm', !!me?.prefs.reduceMotion);
  }, [me]);
  if (me === undefined) return <div className="boot"><img src="/logo.svg" alt="" width="120" height="120" /><p>{waking ? 'Réveil du serveur… jusqu’à une minute.' : 'CRΛZYメGΛNG'}</p></div>;
  return me ? <Chat me={me} reload={load} onLogout={() => setMe(null)} /> : <Gate onDone={load} />;
}
createRoot(document.getElementById('root')!).render(<App />);
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js');
