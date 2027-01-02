import { Clock3 } from 'lucide-react';
import { useMemo, useState } from 'react';
import data from 'emojibase-data/fr/compact.json';
import { safeGet, safeSet } from './api';

type Skin = { unicode: string; tone?: number | number[]; label: string };
type Emoji = { unicode: string; label: string; tags?: string[]; group?: number; skins?: Skin[] };
const LIST = (data as unknown as Emoji[]).filter((e) => e.group !== undefined);
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const INDEX = LIST.map((e) => plain(`${e.label} ${(e.tags || []).join(' ')}`));
const CATEGORIES: [number, string, string][] = [
  [0, '😀', 'Émotions'], [1, '🧑', 'Personnes et corps'], [3, '🐻', 'Animaux et nature'], [4, '🍔', 'Nourriture'],
  [5, '✈️', 'Voyages et lieux'], [6, '⚽', 'Activités'], [7, '💡', 'Objets'], [8, '🔣', 'Symboles'], [9, '🏁', 'Drapeaux'], [2, '🎨', 'Teintes et cheveux'],
];
const TONES = [['0', '✋'], ['1', '✋🏻'], ['2', '✋🏼'], ['3', '✋🏽'], ['4', '✋🏾'], ['5', '✋🏿'], ['all', 'Toutes']];
const recents = () => safeGet('cg-emoji-recent').split(' ').filter(Boolean);

export default function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState(() => (recents().length ? -1 : 0));
  const [tone, setTone] = useState(() => safeGet('cg-emoji-tone') || '0');

  const shown = useMemo(() => {
    const needle = plain(q.trim());
    if (!needle && cat === -1) return recents().map((u) => ({ u, label: u }));
    const found = needle ? LIST.filter((_, i) => INDEX[i].includes(needle)) : LIST.filter((e) => e.group === cat);
    return found.flatMap((e) => {
      if (tone === 'all') return [{ u: e.unicode, label: e.label }, ...(e.skins || []).map((s) => ({ u: s.unicode, label: s.label }))];
      const skin = e.skins?.find((s) => s.tone === Number(tone));
      return [{ u: skin?.unicode || e.unicode, label: skin?.label || e.label }];
    });
  }, [q, cat, tone]);

  function pick(u: string) {
    safeSet('cg-emoji-recent', [u, ...recents().filter((x) => x !== u)].slice(0, 32).join(' '));
    onPick(u);
  }
  return (
    <div className="picker">
      <div className="bar">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher (ex. feu, chat, Bénin)" aria-label="Chercher un emoji"
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
        <select value={tone} aria-label="Couleur de peau" onChange={(e) => { setTone(e.target.value); safeSet('cg-emoji-tone', e.target.value); }}>
          {TONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      {!q && <div className="cats">
        <button type="button" className={cat === -1 ? 'on' : ''} onClick={() => setCat(-1)} aria-label="Récents"><Clock3 /></button>
        {CATEGORIES.map(([g, icon, name]) => <button type="button" key={g} className={cat === g ? 'on' : ''} onClick={() => setCat(g)} aria-label={name} title={name}>{icon}</button>)}
      </div>}
      <div className="grid">
        {shown.map((e) => <button type="button" key={e.u} onClick={() => pick(e.u)} aria-label={e.label} title={e.label}>{e.u}</button>)}
      </div>
      {!shown.length && <p className="muted">Aucun emoji trouvé.</p>}
    </div>
  );
}
