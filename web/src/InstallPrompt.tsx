import { useEffect, useRef, useState } from 'react';
import './InstallPrompt.css';

type InstallChoice = { outcome: 'accepted' | 'dismissed'; platform?: string };
type DeferredInstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
};

type InstallMode = 'native' | 'ios' | 'manual';
const DISMISSED_KEY = 'crazy-gang-install-dismissed';

function isInstalled(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone;
  return standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

function isAppleMobile(): boolean {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export default function InstallPrompt() {
  const deferredPrompt = useRef<DeferredInstallPrompt | null>(null);
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState<InstallMode>('manual');
  const [showHelp, setShowHelp] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (isInstalled()) return;
    try {
      if (sessionStorage.getItem(DISMISSED_KEY) === '1') return;
    } catch {
      // Storage may be disabled; the prompt can still be used.
    }

    let fallbackTimer = 0;
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredPrompt.current = event as DeferredInstallPrompt;
      setMode('native');
      setShowHelp(false);
      setVisible(true);
      window.clearTimeout(fallbackTimer);
    };
    const onInstalled = () => {
      deferredPrompt.current = null;
      setVisible(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onInstalled);
    fallbackTimer = window.setTimeout(() => {
      if (!deferredPrompt.current) {
        setMode(isAppleMobile() ? 'ios' : 'manual');
        setVisible(true);
      }
    }, 1800);

    return () => {
      window.clearTimeout(fallbackTimer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Keep the invitation brief so it never blocks normal use of the app.
  // Opening the installation instructions pauses the automatic dismissal.
  useEffect(() => {
    if (!visible || showHelp) return;
    const autoHideTimer = window.setTimeout(() => setVisible(false), 15000);
    return () => window.clearTimeout(autoHideTimer);
  }, [visible, showHelp]);

  const dismiss = () => {
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // Ignore storage errors.
    }
    setVisible(false);
  };

  const install = async () => {
    const promptEvent = deferredPrompt.current;
    if (!promptEvent || mode !== 'native') {
      setShowHelp(true);
      return;
    }

    setInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      deferredPrompt.current = null;
      if (choice.outcome === 'accepted') setVisible(false);
      else dismiss();
    } catch {
      setShowHelp(true);
    } finally {
      setInstalling(false);
    }
  };

  if (!visible) return null;

  return (
    <aside className="cg-install-wrap" aria-live="polite">
      <section className="cg-install-card" aria-labelledby="cg-install-title">
        <div className="cg-install-heading">
          <img className="cg-install-logo" src="/logo.svg" alt="" />
          <div className="cg-install-copy">
            <span className="cg-install-eyebrow">TON ESPACE. PARTOUT.</span>
            <h2 id="cg-install-title">Rejoins le gang en un geste.</h2>
            <p>Installe CRΛZYメGΛNG sur ton écran d’accueil pour retrouver tes discussions plus rapidement.</p>
          </div>
        </div>

        {showHelp && (
          <div className="cg-install-help">
            <strong>{mode === 'ios' ? 'Sur iPhone ou iPad' : 'Depuis ton navigateur'}</strong>
            {mode === 'ios'
              ? <p>Dans Safari, appuie sur « Partager », puis sur « Sur l’écran d’accueil » et confirme.</p>
              : <p>Ouvre le menu du navigateur (⋮ ou ⋯), puis choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».</p>}
          </div>
        )}

        <div className="cg-install-actions">
          <button type="button" className="cg-install-primary" onClick={install} disabled={installing}>
            {installing ? 'Ouverture…' : mode === 'native' ? 'Installer maintenant' : 'Comment installer ?'}
          </button>
          <button type="button" className="cg-install-later" onClick={dismiss}>Plus tard</button>
        </div>
      </section>
    </aside>
  );
}
