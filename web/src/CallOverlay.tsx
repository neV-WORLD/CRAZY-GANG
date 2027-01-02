import { Maximize2, Mic, MicOff, Minus, PhoneOff, PictureInPicture2, Video, VideoOff, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LiveCall } from './calls';

type LiveKitRoom = {
  connect(url: string, token: string): Promise<void>;
  disconnect(): Promise<void> | void;
  localParticipant: {
    setMicrophoneEnabled(enabled: boolean): Promise<unknown>;
    setCameraEnabled(enabled: boolean): Promise<unknown>;
    getTrackPublication(source: unknown): { track?: { attach(): HTMLElement } } | undefined;
  };
  on(event: unknown, callback: (...args: any[]) => void): void;
  off?(event: unknown, callback: (...args: any[]) => void): void;
  remoteParticipants: Map<string, unknown>;
};
type LiveKitSdk = {
  Room: new (options?: object) => LiveKitRoom;
  RoomEvent: Record<string, unknown>;
  Track: { Source: { Camera: unknown } };
};
declare global { interface Window { LivekitClient?: LiveKitSdk } }

async function loadLiveKit(): Promise<LiveKitSdk> {
  if (window.LivekitClient) return window.LivekitClient;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-livekit-client]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Le SDK LiveKit ne peut pas être chargé.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/dist/livekit-client.umd.min.js';
    script.async = true;
    script.dataset.livekitClient = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Impossible de charger le module d’appel. Vérifie ta connexion.'));
    document.head.appendChild(script);
  });
  if (!window.LivekitClient) throw new Error('Le SDK LiveKit est indisponible.');
  return window.LivekitClient;
}

export default function CallOverlay({ call, onEnd }: { call: LiveCall; onEnd: () => void }) {
  const [status, setStatus] = useState('Connexion à la salle…');
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(false);
  const [camera, setCamera] = useState(call.kind === 'video');
  const [participants, setParticipants] = useState(1);
  const [minimized, setMinimized] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const media = useRef<HTMLDivElement>(null);
  const roomRef = useRef<LiveKitRoom | null>(null);
  const disconnectedRef = useRef(false);

  useEffect(() => {
    setPipSupported(typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let sdk: LiveKitSdk | undefined;
    const attach = (track: any, participant: any) => {
      const element = track.attach() as HTMLElement;
      element.dataset.participant = participant.identity;
      if (track.kind === 'video') element.className = 'cg-call-video';
      else element.className = 'cg-call-audio';
      media.current?.appendChild(element);
    };
    const subscribed = (track: any, _publication: any, participant: any) => attach(track, participant);
    const connected = () => setParticipants(1 + (roomRef.current?.remoteParticipants.size || 0));
    const unsubscribed = (track: any) => { for (const element of track.detach()) element.remove(); };
    const disconnected = () => setParticipants(Math.max(1, roomRef.current?.remoteParticipants.size || 0));
    const start = async () => {
      try {
        sdk = await loadLiveKit();
        if (cancelled) return;
        const room = new sdk.Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        disconnectedRef.current = false;
        room.on(sdk.RoomEvent.TrackSubscribed, subscribed);
        room.on(sdk.RoomEvent.TrackUnsubscribed, unsubscribed);
        room.on(sdk.RoomEvent.ParticipantConnected, connected);
        room.on(sdk.RoomEvent.ParticipantDisconnected, disconnected);
        room.on(sdk.RoomEvent.Disconnected, () => setStatus('Connexion interrompue'));
        await room.connect(call.serverUrl, call.token);
        if (cancelled) {
          if (!disconnectedRef.current) { disconnectedRef.current = true; await room.disconnect(); }
          return;
        }
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
          setMuted(false);
        } catch {
          setMuted(true);
          setError('Microphone indisponible. Vérifie les autorisations du navigateur.');
        }
        if (call.kind === 'video') {
          try {
            await room.localParticipant.setCameraEnabled(true);
            const local = room.localParticipant.getTrackPublication(sdk.Track.Source.Camera)?.track;
            if (local && media.current) {
              const element = local.attach();
              element.className = 'cg-call-video cg-call-self';
              media.current.prepend(element);
            }
          } catch {
            setCamera(false);
            setError((current) => [current, 'Caméra indisponible : tu peux poursuivre en audio.'].filter(Boolean).join(' '));
          }
        }
        setStatus('Connecté');
        connected();
      } catch (e) {
        if (!cancelled) setError((e as Error).message || 'La connexion à l’appel a échoué.');
      }
    };
    void start();
    return () => {
      cancelled = true;
      if (roomRef.current && !disconnectedRef.current) {
        disconnectedRef.current = true;
        void roomRef.current.disconnect();
      }
      roomRef.current = null;
      if (media.current) media.current.replaceChildren();
    };
  }, [call.callId, call.serverUrl, call.token, call.kind]);

  const toggleMic = async () => {
    const next = !muted;
    try {
      await roomRef.current?.localParticipant.setMicrophoneEnabled(!next);
      setMuted(next);
      setError('');
    } catch {
      setMuted(true);
      setError('Accès au microphone refusé ou indisponible.');
    }
  };
  const toggleCamera = async () => {
    const next = !camera;
    try {
      await roomRef.current?.localParticipant.setCameraEnabled(next);
      setCamera(next);
      setError('');
    } catch {
      setCamera(false);
      setError('Accès à la caméra refusé ou indisponible.');
    }
  };
  const openPictureInPicture = async () => {
    const video = media.current?.querySelector('video');
    if (!video || !document.pictureInPictureEnabled || typeof video.requestPictureInPicture !== 'function') {
      setError('La fenêtre vidéo flottante n’est pas disponible dans ce navigateur.');
      return;
    }
    try {
      await video.requestPictureInPicture();
      setMinimized(true);
      setError('');
    } catch {
      setError('Impossible d’ouvrir la vidéo flottante. Tu peux tout de même réduire le panneau d’appel.');
    }
  };

  const hangup = async () => {
    const video = media.current?.querySelector('video');
    if (video && document.pictureInPictureElement === video && document.pictureInPictureEnabled) {
      await document.exitPictureInPicture().catch(() => {});
    }
    const room = roomRef.current;
    if (room && !disconnectedRef.current) {
      disconnectedRef.current = true;
      await room.disconnect();
    }
    onEnd();
  };

  return (
    <div className={`cg-call-backdrop${minimized ? ' is-minimized' : ''}`}>
      <section className={`cg-call panel${minimized ? ' is-minimized' : ''}`}
        role={minimized ? 'region' : 'dialog'} aria-modal={minimized ? undefined : true} aria-label="Appel CRAZY GANG">
        <header>
          <div><h2>{call.kind === 'video' ? 'Appel vidéo' : 'Appel audio'}</h2><small>{status} · {participants} participant{participants > 1 ? 's' : ''}</small></div>
          <div className="cg-call-window-actions">
            <button type="button" onClick={() => setMinimized((value) => !value)}
              aria-label={minimized ? 'Agrandir l’appel' : 'Réduire l’appel'}>
              {minimized ? <Maximize2 /> : <Minus />}
            </button>
            <button type="button" className="cg-call-close" onClick={() => void hangup()} aria-label="Terminer l’appel"><X /></button>
          </div>
        </header>
        {error && <p className="error">{error}</p>}
        <div className={`cg-call-media${minimized ? ' is-minimized' : ''}`} ref={media}>
          {!error && status !== 'Connecté' && <p className="muted">Connexion sécurisée…</p>}
          {minimized && call.kind === 'audio' && status === 'Connecté' && <p className="cg-call-audio-mini">Appel audio en cours</p>}
        </div>
        <footer className={minimized ? 'is-minimized' : ''}>
          <button type="button" onClick={() => void toggleMic()}>{muted ? <MicOff /> : <Mic />} {muted ? 'Micro activé' : 'Couper le micro'}</button>
          {call.kind === 'video' && <button type="button" onClick={() => void toggleCamera()}>{camera ? <Video /> : <VideoOff />} {camera ? 'Caméra' : 'Activer caméra'}</button>}
          {call.kind === 'video' && pipSupported && <button type="button" onClick={() => void openPictureInPicture()}><PictureInPicture2 /> Fenêtre vidéo</button>}
          <button type="button" className="danger" onClick={() => void hangup()}><PhoneOff /> Raccrocher</button>
        </footer>
      </section>
    </div>
  );
}
