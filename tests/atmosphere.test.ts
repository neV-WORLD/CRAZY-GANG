import { describe, expect, it } from 'vitest';
import type { Message } from '../web/src/types';
import { detectAtmosphere } from '../web/src/atmosphere';

function message(body: string, reactions: Message['reactions'] = [], deleted_at: string | null = null): Message {
  return {
    id: crypto.randomUUID(), seq: 1, room_id: 'room', user_id: 'member', client_id: 'client-123456',
    body, sticker: null, expression: null, reply_to: null, created_at: new Date().toISOString(),
    edited_at: null, deleted_at, pinned_at: null, quote: null, attachments: [], reactions,
  };
}

describe('ambiance de salon', () => {
  it('reste calme sans signal émotionnel', () => {
    expect(detectAtmosphere([])).toBe('impassible');
    expect(detectAtmosphere([message('Le rendez-vous est à 18 heures.')])).toBe('impassible');
  });
  it('reconnaît un échange amusant', () => {
    expect(detectAtmosphere([message('PTDR 😂')])).toBe('fou_rire');
  });
  it('reconnaît les marques de tendresse', () => {
    expect(detectAtmosphere([message('❤️❤️❤️')])).toBe('tendresse');
  });
  it('utilise aussi les réactions reçues', () => {
    expect(detectAtmosphere([message('Bien reçu', [{ emoji: '😂', count: 4, users: ['a','b','c','d'] }])])).toBe('fou_rire');
  });
  it('ignore les messages supprimés', () => {
    expect(detectAtmosphere([message('😂😂', [], new Date().toISOString())])).toBe('impassible');
  });
});
