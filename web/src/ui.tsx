import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import type { Member } from './types';
import { EXPRESSIONS } from '../../server/shared';

export const expr = (k?: string | null) => (k ? (EXPRESSIONS as Record<string, string>)[k] : undefined);

const EXPRESSION_CELLS: Record<string, [number, number]> = {
  impassible: [0, 0], rire: [1, 0], joie: [1, 0], fou_rire: [2, 0],
  tendresse: [4, 0], choc: [0, 1], clin_oeil: [1, 1], provocation: [2, 1],
  doute: [3, 1], gene: [4, 1], tristesse: [0, 2], larmes: [1, 2],
  colere: [2, 2], furieux: [3, 2], fatigue: [4, 2],
};

export function ExpressionFace({ expression, size = 28, overlay = false }: { expression: string; size?: number; overlay?: boolean }) {
  const cell = EXPRESSION_CELLS[expression];
  if (!cell) {
    const fallback = expr(expression);
    return fallback ? <span className={overlay ? 'face face-emoji' : 'expression-face-emoji'} style={{ width: size, height: size }}>{fallback}</span> : null;
  }
  const [column, row] = cell;
  return <span className={overlay ? 'face face-art' : 'expression-face-art'} aria-label={expression.replace('_', ' ')} title={expression.replace('_', ' ')}
    style={{ width: size, height: size, backgroundPosition: `${column * 25}% ${row * 50}%` }} />;
}

export function Avatar({ m, expression, atmosphere, online, size = 36 }: {
  m?: Member; expression?: string | null; atmosphere?: string; online?: boolean; size?: number;
}) {
  const selected = expression || m?.expression;
  const face = selected === 'off' ? '' : selected && selected !== 'auto' ? selected : atmosphere || '';
  return (
    <span className="avatar" style={{ width: size, height: size, background: m?.color || '#555', fontSize: size * 0.42 }}>
      {m?.avatar ? <img src={`/api/files/${m.avatar}`} alt="" /> : (m?.nickname[0] || '?').toUpperCase()}
      {face && <ExpressionFace expression={face} size={Math.max(20, size * 0.72)} overlay />}
      {online && <span className="dot" aria-label="en ligne" />}
    </span>
  );
}
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="veil" onClick={onClose}>
      <section className="panel modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><h2>{title}</h2><button onClick={onClose} aria-label="Fermer"><X /></button></header>
        <div className="scroll">{children}</div>
      </section>
    </div>
  );
}
export const size = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' Go' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' Mo' : Math.ceil(n / 1e3) + ' Ko');
export function InstallGuide() {
  return (
    <div className="guide">
      <p><b>Android (Chrome)</b> : menu ⋮ puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».</p>
      <p><b>iPhone (Safari)</b> : bouton Partager puis « Sur l’écran d’accueil ». Les notifications ne marchent que depuis l’application ainsi installée (iOS 16.4 ou plus).</p>
      <p><b>Ordinateur (Chrome, Edge)</b> : icône d’installation à droite de la barre d’adresse.</p>
    </div>
  );
}
