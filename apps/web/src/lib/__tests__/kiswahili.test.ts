import { describe, expect, it } from 'vitest';
import { swahiliDate, swahiliGreeting } from '../kiswahili';

describe('kiswahili', () => {
  it('writes the date the Kenyan way', () => {
    expect(swahiliDate(new Date(2026, 10, 20))).toBe('Ijumaa, 20 Novemba');
    expect(swahiliDate(new Date(2026, 0, 4))).toBe('Jumapili, 4 Januari');
  });
  it('greets by the time of day', () => {
    expect(swahiliGreeting(new Date(2026, 10, 20, 8)).sw).toBe('Habari za asubuhi');
    expect(swahiliGreeting(new Date(2026, 10, 20, 13)).sw).toBe('Habari za mchana');
    expect(swahiliGreeting(new Date(2026, 10, 20, 18)).sw).toBe('Habari za jioni');
    expect(swahiliGreeting(new Date(2026, 10, 20, 23)).sw).toBe('Usiku mwema');
  });
});
