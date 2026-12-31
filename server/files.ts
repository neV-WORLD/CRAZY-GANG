import { fileTypeFromBuffer } from 'file-type';
import type { Permission } from './shared.js';

export type Category = 'image' | 'gif' | 'video' | 'audio' | 'voice' | 'document';
export const CATEGORY_PERMISSION: Record<Category, Permission> = {
  image: 'send_images', gif: 'send_gif', video: 'send_video', audio: 'send_audio', voice: 'send_voice', document: 'send_documents',
};
const TYPES: Record<string, { cat: Category; mime: string; detect: string[] }> = {
  jpg: { cat: 'image', mime: 'image/jpeg', detect: ['jpg'] }, jpeg: { cat: 'image', mime: 'image/jpeg', detect: ['jpg'] },
  png: { cat: 'image', mime: 'image/png', detect: ['png', 'apng'] }, webp: { cat: 'image', mime: 'image/webp', detect: ['webp'] },
  heic: { cat: 'image', mime: 'image/heic', detect: ['heic'] }, gif: { cat: 'gif', mime: 'image/gif', detect: ['gif'] },
  mp4: { cat: 'video', mime: 'video/mp4', detect: ['mp4', 'm4v'] }, webm: { cat: 'video', mime: 'video/webm', detect: ['webm'] },
  mov: { cat: 'video', mime: 'video/quicktime', detect: ['mov', 'mp4'] },
  mp3: { cat: 'audio', mime: 'audio/mpeg', detect: ['mp3'] }, m4a: { cat: 'audio', mime: 'audio/mp4', detect: ['m4a', 'mp4'] },
  ogg: { cat: 'audio', mime: 'audio/ogg', detect: ['ogg', 'opus', 'oga'] }, wav: { cat: 'audio', mime: 'audio/wav', detect: ['wav'] },
  pdf: { cat: 'document', mime: 'application/pdf', detect: ['pdf'] },
  docx: { cat: 'document', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', detect: ['docx', 'zip'] },
  xlsx: { cat: 'document', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', detect: ['xlsx', 'zip'] },
  pptx: { cat: 'document', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', detect: ['pptx', 'zip'] },
  txt: { cat: 'document', mime: 'text/plain; charset=utf-8', detect: [] },
};
const OOXML: Record<string, string> = { docx: 'word/', xlsx: 'xl/', pptx: 'ppt/' };

export const extOf = (name: string) => name.toLowerCase().split('.').pop() || '';
export function declare(filename: string, voice: boolean): { ext: string; category: Category; mime: string } | null {
  const ext = extOf(filename), t = TYPES[ext];
  if (!t) return null;
  if (voice) {
    // Les navigateurs enregistrent la voix en WebM, MP4 ou Ogg.
    if (!['webm', 'm4a', 'mp4', 'ogg'].includes(ext)) return null;
    return { ext, category: 'voice', mime: ext === 'webm' ? 'audio/webm' : ext === 'ogg' ? 'audio/ogg' : 'audio/mp4' };
  }
  return { ext, category: t.cat, mime: t.mime };
}

/** Vérifie que le contenu réel correspond à l'extension. head = début du fichier, tail = fin. */
export async function contentMatches(ext: string, head: Buffer, tail: Buffer): Promise<boolean> {
  const found = await fileTypeFromBuffer(head).catch(() => undefined);
  if (ext === 'txt') {
    if (found || head.includes(0) || tail.includes(0)) return false;
    return !/^\s*(<!doctype html|<html|<script|<svg|#!)/i.test(head.toString('utf8', 0, 512));
  }
  if (!found || !TYPES[ext].detect.includes(found.ext)) return false;
  if (OOXML[ext]) {
    const all = head.toString('latin1') + tail.toString('latin1');
    // Refus des macros et des archives ordinaires renommées.
    return all.includes(OOXML[ext]) && all.includes('[Content_Types].xml') && !all.includes('vbaProject');
  }
  return true;
}
