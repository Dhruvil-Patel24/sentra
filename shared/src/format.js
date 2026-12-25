/* Dates, amounts and number plates, written the same way on every page. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAY = 864e5;

/** 25 Dec 2026 */
export function day(time) {
  const d = new Date(time);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** 4:42 pm */
export function clock(time) {
  const d = new Date(time);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
}

/** Today, Yesterday, 12 Dec, or 12 Dec 2025 when it was another year */
export function dayName(time, now = Date.now()) {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day(time) === day(now)) return 'Today';
  if (day(time) === day(yesterday)) return 'Yesterday';
  return new Date(time).getFullYear() === new Date(now).getFullYear() ? day(time).slice(0, -5) : day(time);
}

/** Today, 4:42 pm */
export const when = (time) => `${dayName(time)}, ${clock(time)}`;

/** For the middle of a sentence: "paid today, 4:42 pm" */
export const lower = (words) => words.replace(/^(Today|Yesterday)/, (word) => word.toLowerCase());

/** Whole days until this time. 0 is today, below 0 is past. */
export function daysUntil(time, now = Date.now()) {
  return Math.round((new Date(time).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY);
}

/** ₹1,500 */
export const money = (amount) => `₹${amount.toLocaleString('en-IN')}`;

/** .92 → 92% */
export const percent = (share) => `${Math.round(share * 100)}%`;

export const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

// ---------- Number plates: GJ 01 AB 1234, or 22 BH 1234 AA ----------

const USUAL = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{4})$/;
const BHARAT = /^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/;

export const cleanPlate = (plate) => (plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function isPlate(plate) {
  return USUAL.test(cleanPlate(plate)) || BHARAT.test(cleanPlate(plate));
}

export function prettyPlate(plate) {
  const parts = cleanPlate(plate).match(USUAL) || cleanPlate(plate).match(BHARAT);
  return parts ? parts.slice(1).join(' ') : cleanPlate(plate);
}
