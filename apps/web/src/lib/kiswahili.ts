/**
 * Dates and greetings in Kiswahili, for the sign-in screen. Written out (not Intl) because browsers differ in whether
 * they ship the sw-KE locale, and a till must say the same thing on every machine.
 */
const DAYS = ['Jumapili', 'Jumatatu', 'Jumanne', 'Jumatano', 'Alhamisi', 'Ijumaa', 'Jumamosi'];
const MONTHS = ['Januari', 'Februari', 'Machi', 'Aprili', 'Mei', 'Juni', 'Julai', 'Agosti', 'Septemba', 'Oktoba', 'Novemba', 'Desemba'];

/** "Ijumaa, 20 Novemba" */
export function swahiliDate(d: Date): string {
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** The greeting for the time of day, with its English. */
export function swahiliGreeting(d: Date): { sw: string; en: string } {
  const h = d.getHours();
  if (h >= 5 && h < 12) return { sw: 'Habari za asubuhi', en: 'Good morning' };
  if (h >= 12 && h < 16) return { sw: 'Habari za mchana', en: 'Good afternoon' };
  if (h >= 16 && h < 20) return { sw: 'Habari za jioni', en: 'Good evening' };
  return { sw: 'Usiku mwema', en: 'Good night' };
}
