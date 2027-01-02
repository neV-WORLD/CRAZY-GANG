import type { Prefs } from './types';

export type Cue = 'dm' | 'room' | 'mention' | 'activity';
export const CUES: [Cue, keyof Prefs, string][] = [
  ['dm', 'soundDm', 'Message privé'], ['room', 'soundRoom', 'Message dans un salon'],
  ['mention', 'soundMention', 'Mention ou réponse'], ['activity', 'soundActivity', 'Réaction'],
];
const TONES: Record<Cue, number[]> = { dm: [660, 990], room: [520], mention: [880, 1175, 880], activity: [740, 932] };
let ctx: AudioContext | undefined;

/** Les navigateurs n'autorisent le son qu'après un geste de l'utilisateur. */
export function unlockSound() {
  try { ctx ||= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); } catch { /* son indisponible */ }
}
export function inQuietHours(p: Prefs, now = new Date()) {
  const { quietStart: a, quietEnd: b } = p;
  if (!a || !b || a === b) return false;
  const t = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return a < b ? t >= a && t < b : t >= a || t < b;
}
export function tone(cue: Cue, volume = 0.5) {
  unlockSound();
  if (!ctx || ctx.state !== 'running') return;
  TONES[cue].forEach((f, i) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain(), at = ctx!.currentTime + i * 0.09;
    o.type = cue === 'room' ? 'sine' : 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * 0.14), at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
    o.connect(g).connect(ctx!.destination); o.start(at); o.stop(at + 0.16);
  });
}
export function play(cue: Cue, p: Prefs, priority = false) {
  const key = CUES.find((c) => c[0] === cue)![1];
  if (p.sound === false || (p.dnd && !priority) || p[key] === false || (inQuietHours(p) && !priority)) return;
  tone(cue, p.volume ?? 0.5);
}
