// Utilidades de fechas para Chile (DD/MM/AAAA) y períodos mensuales (YYYY-MM).

export const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function getTodayISO(date = new Date()) {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
}

export function getCurrentMonthKey(date = new Date()) {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  return `${year}-${month}`;
}

export function parseMonthKey(monthKey) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(monthKey ?? '').trim());
  if (!match) {
    throw new Error(`Período mensual inválido: "${monthKey}". Usa formato AAAA-MM.`);
  }
  return {
    year: Number.parseInt(match[1], 10),
    month: Number.parseInt(match[2], 10),
  };
}

export function formatMonthLabel(monthKey) {
  const { year, month } = parseMonthKey(monthKey);
  return `${MONTH_NAMES_ES[month - 1]} ${year}`;
}

export function getNextMonthKey(monthKey) {
  const { year, month } = parseMonthKey(monthKey);
  if (month === 12) {
    return `${year + 1}-01`;
  }
  return `${year}-${pad2(month + 1)}`;
}

export function getPreviousMonthKey(monthKey) {
  const { year, month } = parseMonthKey(monthKey);
  if (month === 1) {
    return `${year - 1}-12`;
  }
  return `${year}-${pad2(month - 1)}`;
}

export function addMonthsToMonthKey(monthKey, offset = 0) {
  const { year, month } = parseMonthKey(monthKey);
  const totalMonths = year * 12 + (month - 1) + Number(offset || 0);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
  return `${targetYear}-${pad2(targetMonth)}`;
}

export function getMonthRange(startMonthKey, count = 6) {
  const result = [];
  for (let i = 0; i < count; i += 1) {
    result.push(addMonthsToMonthKey(startMonthKey, i));
  }
  return result;
}

export function getDaysInMonth(monthKey) {
  const { year, month } = parseMonthKey(monthKey);
  return new Date(year, month, 0).getDate();
}

export function getMonthWeekdayOffset(monthKey) {
  const { year, month } = parseMonthKey(monthKey);
  const jsDay = new Date(year, month - 1, 1).getDay(); // 0=Sun..6=Sat
  return (jsDay + 6) % 7; // 0=Mon..6=Sun
}

export function monthsBetween(fromDateISO, toDateISO) {
  if (!isValidISODate(fromDateISO) || !isValidISODate(toDateISO)) return 0;
  const [y1, m1] = fromDateISO.split('-').map(Number);
  const [y2, m2] = toDateISO.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

export function isValidISODate(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate ?? '').trim());
  if (!match) return false;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const test = new Date(year, month - 1, day);
  return (
    test.getFullYear() === year &&
    test.getMonth() === month - 1 &&
    test.getDate() === day
  );
}

export function formatDateCL(isoOrTimestamp) {
  if (!isoOrTimestamp) return '—';
  const str = String(isoOrTimestamp).trim();
  const datePart = str.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return str;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function buildDueDateForMonth(monthKey, dueDay = 5) {
  const { year, month } = parseMonthKey(monthKey);
  const maxDay = new Date(year, month, 0).getDate();
  const numericDay = Math.max(1, Math.min(maxDay, Number.parseInt(dueDay, 10) || 1));
  return `${year}-${pad2(month)}-${pad2(numericDay)}`;
}

export function getDefaultDateForMonth(monthKey, todayISO = getTodayISO()) {
  if (todayISO.startsWith(`${monthKey}-`)) {
    return todayISO;
  }
  return `${monthKey}-01`;
}

export function isLeapYear(year) {
  const y = Number(year);
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function getDaysInMonthYear(year, month) {
  return new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
}

export function addDaysISO(isoDate, days = 0) {
  if (!isValidISODate(isoDate)) {
    throw new Error(`Fecha inválida para desplazamiento: "${isoDate}"`);
  }
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Math.round(Number(days) || 0)));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function addMonthsClampedISO(isoDate, months = 1, anchorDay = null) {
  if (!isValidISODate(isoDate)) {
    throw new Error(`Fecha inválida: "${isoDate}"`);
  }
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const desiredDay = anchorDay ? Math.max(1, Math.min(31, Number(anchorDay))) : d;
  const totalMonths = y * 12 + (m - 1) + Math.round(Number(months) || 0);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const maxDay = getDaysInMonthYear(targetYear, targetMonth);
  const clampedDay = Math.min(desiredDay, maxDay);
  return `${targetYear}-${pad2(targetMonth)}-${pad2(clampedDay)}`;
}

export function addYearsClampedISO(isoDate, years = 1, anchorDay = null) {
  if (!isValidISODate(isoDate)) {
    throw new Error(`Fecha inválida: "${isoDate}"`);
  }
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const desiredDay = anchorDay ? Math.max(1, Math.min(31, Number(anchorDay))) : d;
  const targetYear = y + Math.round(Number(years) || 0);
  const maxDay = getDaysInMonthYear(targetYear, m);
  const clampedDay = Math.min(desiredDay, maxDay);
  return `${targetYear}-${pad2(m)}-${pad2(clampedDay)}`;
}

export function getLastDayOfMonthISO(monthKey) {
  const { year, month } = parseMonthKey(monthKey);
  const maxDay = getDaysInMonthYear(year, month);
  return `${year}-${pad2(month)}-${pad2(maxDay)}`;
}

export function getWeekDatesISO(anchorDateISO = getTodayISO()) {
  const base = isValidISODate(anchorDateISO) ? anchorDateISO : getTodayISO();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = (jsDay + 6) % 7;
  const monday = addDaysISO(base, -offsetToMonday);
  return Array.from({ length: 7 }, (_, i) => addDaysISO(monday, i));
}

export function diffDaysISO(fromISO, toISO) {
  if (!isValidISODate(fromISO) || !isValidISODate(toISO)) return 0;
  const [y1, m1, d1] = fromISO.split('-').map(Number);
  const [y2, m2, d2] = toISO.split('-').map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((ms2 - ms1) / 86400000);
}
