import type { Message } from './types';

export type Atmosphere =
  | 'impassible' | 'rire' | 'fou_rire' | 'joie' | 'tendresse'
  | 'choc' | 'colere' | 'tristesse' | 'doute' | 'provocation' | 'fatigue';

export const ATMOSPHERE_LABELS: Record<Atmosphere, string> = {
  impassible: 'Calme',
  rire: 'Sourires',
  fou_rire: 'Fous rires',
  joie: 'Bonne humeur',
  tendresse: 'Bienveillance',
  choc: 'Surprise',
  colere: 'Tension',
  tristesse: 'Émotion',
  doute: 'Curiosité',
  provocation: 'Taquinerie',
  fatigue: 'Mode tranquille',
};

const WORD_CUES: Record<Atmosphere, RegExp[]> = {
  impassible: [],
  rire: [/😄|😆|😁|😅|😀/u, /\b(?:haha+|hehe+|lol+)\b/iu],
  fou_rire: [/😂|🤣|😹/u, /\b(?:ptdr|mdrr?|mort de rire|jpp|trop drôle)\b/iu],
  joie: [/🥳|🎉|🎊|🔥/u, /\b(?:bravo|félicitations|gg|on a gagné|yes+)\b/iu],
  tendresse: [/❤️|♥️|💕|💖|🥰|😍|😘/u, /\b(?:je t'aime|je t’adore|adorable|trop mignon)\b/iu],
  choc: [/😱|😮|😲|🤯/u, /\b(?:wow+|incroyable|sérieux|quoi[?!]*)\b/iu],
  colere: [/😡|🤬|😤|😠/u, /\b(?:ça suffit|stop|énervé|en colère)\b/iu],
  tristesse: [/😢|😭|😞|😔|🥺/u, /\b(?:triste|dommage|désolé|je suis déçu)\b/iu],
  doute: [/🤔|🤨|🧐|❓/u, /\b(?:pourquoi|comment ça|je ne comprends pas|j'hésite)\b/iu],
  provocation: [/😏|😈|😉/u, /\b(?:tu verras|chiche|oserais-tu)\b/iu],
  fatigue: [/😴|🥱|💤/u, /\b(?:dodo|bonne nuit|fatigué|je baille)\b/iu],
};

const REACTION_MOODS: Record<string, Atmosphere> = {
  '😂': 'fou_rire', '🤣': 'fou_rire', '😄': 'rire', '😆': 'rire',
  '❤️': 'tendresse', '🥰': 'tendresse', '😍': 'tendresse',
  '🥳': 'joie', '🎉': 'joie', '🔥': 'joie',
  '😮': 'choc', '😱': 'choc',
  '😡': 'colere', '😠': 'colere',
  '😢': 'tristesse', '😭': 'tristesse',
  '🤔': 'doute', '🤨': 'doute',
  '😏': 'provocation', '😉': 'provocation',
  '😴': 'fatigue', '🥱': 'fatigue',
};

export function detectAtmosphere(messages: readonly Message[]): Atmosphere {
  const recent = messages.filter((message) => !message.deleted_at).slice(-24);
  if (!recent.length) return 'impassible';

  const scores = new Map<Atmosphere, number>();
  for (const [index, message] of recent.entries()) {
    const recency = 0.7 + (0.6 * (index + 1)) / recent.length;
    const body = message.body || '';
    for (const [mood, patterns] of Object.entries(WORD_CUES) as [Atmosphere, RegExp[]][]) {
      if (patterns.some((pattern) => pattern.test(body))) {
        scores.set(mood, (scores.get(mood) || 0) + 1.6 * recency);
      }
    }
    for (const reaction of message.reactions || []) {
      const mood = REACTION_MOODS[reaction.emoji];
      if (!mood) continue;
      scores.set(mood, (scores.get(mood) || 0) + Math.min(reaction.count, 4) * 0.45 * recency);
    }
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  if (!ranked.length || ranked[0][1] < 2.0) return 'impassible';
  if (ranked.length > 1 && ranked[0][1] - ranked[1][1] < 0.18) return 'impassible';
  return ranked[0][0];
}
