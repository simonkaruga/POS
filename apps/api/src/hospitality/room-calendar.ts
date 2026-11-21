/**
 * iCal (RFC 5545) for hotel room calendars: just what Airbnb, Booking.com, Expedia and VRBO exchange. Each publishes a
 * room's bookings as an .ics address and imports one; that keeps a small property's calendars in step without a paid
 * channel-manager contract.
 */
import { lookup } from 'dns/promises';
import { isIP } from 'net';

export interface CalendarEvent {
  uid: string;
  summary: string | null;
  /** First night (a whole day, Kenya calendar). */
  start: Date;
  /** The day the guest leaves: exclusive, as iCal all-day events are. */
  end: Date;
}

/** Undo iCal line folding (a continuation line starts with a space or tab). */
function unfold(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

/** A DTSTART/DTEND value: 20261215 (a date) or 20261215T120000[Z] (a time, which we read as its Kenya date). */
function parseIcsDate(value: string): Date | null {
  const v = value.trim();
  const d = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v);
  if (!d) return null;
  const [, y, m, day, hh, mm, ss, z] = d;
  if (!hh) return new Date(`${y}-${m}-${day}T00:00:00+03:00`);
  const instant = new Date(`${y}-${m}-${day}T${hh}:${mm}:${ss}${z ? 'Z' : '+03:00'}`);
  if (Number.isNaN(instant.getTime())) return null;
  // Whole days: the Kenya date the moment falls on.
  const k = new Date(instant.getTime() + 3 * 3600_000);
  return new Date(`${k.toISOString().slice(0, 10)}T00:00:00+03:00`);
}

export function parseIcs(text: string): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  let cur: Record<string, string> | null = null;
  for (const line of unfold(String(text ?? ''))) {
    if (line.startsWith('BEGIN:VEVENT')) { cur = {}; continue; }
    if (line.startsWith('END:VEVENT')) {
      if (cur) {
        const start = cur.DTSTART ? parseIcsDate(cur.DTSTART) : null;
        let end = cur.DTEND ? parseIcsDate(cur.DTEND) : null;
        if (start && (!end || end <= start)) end = new Date(start.getTime() + 24 * 3600_000);
        const cancelled = (cur.STATUS ?? '').toUpperCase() === 'CANCELLED';
        if (start && end && !cancelled) {
          events.push({ uid: (cur.UID || `${start.toISOString()}-${end.toISOString()}`).slice(0, 255), summary: cur.SUMMARY ? unescapeText(cur.SUMMARY).slice(0, 200) : null, start, end });
        }
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const name = line.slice(0, idx).split(';')[0].toUpperCase();
    if (['UID', 'SUMMARY', 'DTSTART', 'DTEND', 'STATUS'].includes(name)) cur[name] = line.slice(idx + 1);
  }
  return events;
}

const unescapeText = (s: string) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');
/** yyyyMMdd of the Kenya calendar day a moment falls on. */
const kenyaDate = (d: Date) => new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** A room's calendar for the channels to import: every stay as all-day events, guest names left out. */
export function buildIcs(roomLabel: string, stays: Array<{ uid: string; start: Date; end: Date; summary?: string }>, now = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Faida POS//Room calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(roomLabel)}`,
  ];
  for (const s of stays) {
    const end = s.end > s.start ? s.end : new Date(s.start.getTime() + 24 * 3600_000);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeText(s.uid)}`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${kenyaDate(s.start)}`,
      `DTEND;VALUE=DATE:${kenyaDate(end)}`,
      `SUMMARY:${escapeText(s.summary ?? 'Not available')}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

function isPrivateAddress(ip: string): boolean {
  if (ip.includes(':')) {
    const v = ip.toLowerCase();
    return v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v === '::' || v.startsWith('::ffff:127.') || v.startsWith('::ffff:10.') || v.startsWith('::ffff:192.168.');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** A channel's calendar address must be https and on the public internet (never this server's own network). */
export async function assertSafeCalendarUrl(raw: string): Promise<URL> {
  let url: URL;
  try { url = new URL(String(raw ?? '').trim()); } catch { throw new Error('That is not a web address.'); }
  if (url.protocol !== 'https:') throw new Error('The calendar address must start with https://');
  const host = url.hostname;
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error('That calendar address is not on the public internet.');
  return url;
}

/** Fetch a channel's calendar: https only, public hosts only, 15 seconds, 2 MB at most. */
export async function fetchCalendar(raw: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const url = await assertSafeCalendarUrl(raw);
  const res = await fetchImpl(url.toString(), { redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { Accept: 'text/calendar, text/plain' } });
  if (!res.ok) throw new Error(`The channel answered ${res.status}`);
  const text = await res.text();
  if (text.length > 2_000_000) throw new Error('That calendar is too large');
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('That address did not return a calendar (.ics)');
  return text;
}
