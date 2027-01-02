import { createRequire } from 'node:module';
type Row = { unicode: string; group?: number; skins?: { unicode: string }[] };
// Liste officielle Unicode (emojibase), variantes de couleur de peau comprises.
const rows = createRequire(import.meta.url)('emojibase-data/en/compact.json') as Row[];
const ALL = new Set(rows.filter((r) => r.group !== undefined).flatMap((r) => [r.unicode, ...(r.skins || []).map((s) => s.unicode)]));
export const isEmoji = (s: string) => ALL.has(s);
