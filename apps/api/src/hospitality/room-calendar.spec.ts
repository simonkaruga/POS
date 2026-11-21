import { assertSafeCalendarUrl, buildIcs, parseIcs } from './room-calendar';

const AIRBNB = [
  'BEGIN:VCALENDAR', 'PRODID:-//Airbnb Inc//Hosting Calendar 1.0//EN', 'VERSION:2.0',
  'BEGIN:VEVENT', 'DTEND;VALUE=DATE:20261218', 'DTSTART;VALUE=DATE:20261215', 'UID:1418fb94e984-abc@airbnb.com',
  'SUMMARY:Reserved', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTEND;VALUE=DATE:20261225', 'DTSTART;VALUE=DATE:20261224', 'UID:blocked-1@airbnb.com',
  'SUMMARY:Airbnb (Not available)', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART:20261228T110000Z', 'DTEND:20261230T080000Z', 'UID:booking-com-7',
  'SUMMARY:CLOSED - Not avail', 'DESCRIPTION:long text', ' continued on a folded line', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270101', 'DTEND;VALUE=DATE:20270103', 'UID:gone', 'STATUS:CANCELLED', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

describe('parseIcs', () => {
  it('reads Airbnb and Booking.com stays as whole Kenya days, and skips cancelled ones', () => {
    const e = parseIcs(AIRBNB);
    expect(e.map((x) => x.uid)).toEqual(['1418fb94e984-abc@airbnb.com', 'blocked-1@airbnb.com', 'booking-com-7']);
    expect(e[0].start.toISOString()).toBe('2026-12-14T21:00:00.000Z'); // 15 Dec 00:00 EAT
    expect(e[0].end.toISOString()).toBe('2026-12-17T21:00:00.000Z');
    expect(e[2].start.toISOString()).toBe('2026-12-27T21:00:00.000Z'); // 28 Dec, 14:00 EAT
    expect(e[1].summary).toBe('Airbnb (Not available)');
  });

  it('survives junk', () => {
    expect(parseIcs('')).toEqual([]);
    expect(parseIcs('<html>not a calendar</html>')).toEqual([]);
  });
});

describe('buildIcs', () => {
  it('writes all-day events a channel can import, and reads back the same', () => {
    const ics = buildIcs('Room 12', [{ uid: 'b1@faida', start: new Date('2026-12-14T21:00:00Z'), end: new Date('2026-12-17T21:00:00Z') }]);
    expect(ics).toContain('DTSTART;VALUE=DATE:20261215');
    expect(ics).toContain('DTEND;VALUE=DATE:20261218');
    expect(ics).not.toMatch(/guest/i);
    const back = parseIcs(ics);
    expect(back).toHaveLength(1);
    expect(back[0].uid).toBe('b1@faida');
  });
});

describe('assertSafeCalendarUrl', () => {
  it('only accepts https addresses on the public internet', async () => {
    await expect(assertSafeCalendarUrl('http://example.com/cal.ics')).rejects.toThrow('https');
    await expect(assertSafeCalendarUrl('https://127.0.0.1/cal.ics')).rejects.toThrow('public internet');
    await expect(assertSafeCalendarUrl('https://192.168.1.10/cal.ics')).rejects.toThrow('public internet');
    await expect(assertSafeCalendarUrl('https://10.0.0.5/cal.ics')).rejects.toThrow('public internet');
    await expect(assertSafeCalendarUrl('not a url')).rejects.toThrow('web address');
    await expect(assertSafeCalendarUrl('https://8.8.8.8/cal.ics')).resolves.toBeInstanceOf(URL);
  });
});
