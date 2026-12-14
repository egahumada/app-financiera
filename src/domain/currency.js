// Formateo y parseo determinista de pesos chilenos (CLP).

export function parseCLP(rawValue, { allowZero = false } = {}) {
  if (rawValue === null || rawValue === undefined) return null;
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) return null;
    const rounded = Math.round(rawValue);
    if (rounded < 0) return null;
    if (!allowZero && rounded === 0) return null;
    return rounded;
  }

  const text = String(rawValue).trim();
  if (!text) return null;
  if (text.startsWith('-')) return null;

  // Eliminar símbolo $, CLP, espacios y separadores de miles (.)
  const normalized = text
    .replace(/CLP/gi, '')
    .replace(/\$/g, '')
    .replace(/\s+/g, '')
    .replace(/\./g, '')
    .replace(/,/g, '');

  if (!/^\d+$/.test(normalized)) return null;

  const num = Number.parseInt(normalized, 10);
  if (!Number.isSafeInteger(num) || num < 0) return null;
  if (!allowZero && num === 0) return null;
  return num;
}

export function formatCLP(amount, { showSuffix = true } = {}) {
  const numeric = Number(amount);
  const safe = Number.isFinite(numeric) ? Math.round(numeric) : 0;
  const sign = safe < 0 ? '-' : '';
  const absDigits = Math.abs(safe).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}$${absDigits}${showSuffix ? ' CLP' : ''}`;
}

export function formatCLPNumber(amount) {
  const numeric = Number(amount);
  const safe = Number.isFinite(numeric) ? Math.max(0, Math.round(numeric)) : 0;
  return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatPercentageCL(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '—';
  }
  const rounded = Math.round(Number(value) * 10) / 10;
  return `${rounded.toString().replace('.', ',')}%`;
}
