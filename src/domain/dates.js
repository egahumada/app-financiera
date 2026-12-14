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
