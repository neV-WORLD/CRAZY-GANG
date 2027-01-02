import { describe, expect, it } from 'vitest';
import { inQuietHours } from '../web/src/sound.js';

const at = (h: number, m = 0) => new Date(2027, 0, 2, h, m);
describe('heures calmes', () => {
  it('gère une plage qui passe minuit', () => {
    const p = { quietStart: '22:00', quietEnd: '07:00' };
    expect([at(23), at(3), at(6, 59)].map((d) => inQuietHours(p, d))).toEqual([true, true, true]);
    expect([at(7), at(12), at(21, 59)].map((d) => inQuietHours(p, d))).toEqual([false, false, false]);
  });
  it('gère une plage de journée et l’absence de réglage', () => {
    expect(inQuietHours({ quietStart: '12:00', quietEnd: '14:00' }, at(13))).toBe(true);
    expect(inQuietHours({}, at(3))).toBe(false);
  });
});
