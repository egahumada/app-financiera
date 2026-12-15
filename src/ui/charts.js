import { formatCLP } from '../domain/currency.js';
import { escapeHtml } from './utils.js';

function formatShortCLP(value) {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1000000) {
    const m = Math.round((abs / 1000000) * 10) / 10;
    return `${sign}$${String(m).replace('.', ',')}M`;
  }
  if (abs >= 1000) {
    const k = Math.round(abs / 1000);
    return `${sign}$${k}k`;
  }
  return `${sign}$${Math.round(abs)}`;
}

function shortMonthLabel(label = '') {
  const parts = String(label).trim().split(' ');
  if (parts.length >= 2) {
    return `${parts[0].slice(0, 3)} ${parts[1].slice(2)}`;
  }
  return String(label).slice(0, 6);
}

export function renderTrendLineChartSVG({
  series = [],
  lines = [],
  emptyMessage = 'Registra movimientos para visualizar tendencias.',
  testId = 'trend-line-chart',
} = {}) {
  if (!series.length) {
    return `<p class="field-hint">${escapeHtml(emptyMessage)}</p>`;
  }

  const width = 620;
  const height = 220;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allValues = [];
  for (const row of series) {
    for (const line of lines) {
      allValues.push(Number(row[line.key]) || 0);
    }
  }
  const minVal = Math.min(0, ...allValues);
  const maxVal = Math.max(1, ...allValues);
  const span = Math.max(1, maxVal - minVal);

  const getX = (idx) => {
    if (series.length === 1) return padLeft + plotW / 2;
    return padLeft + (idx / (series.length - 1)) * plotW;
  };
  const getY = (val) => padTop + plotH - ((val - minVal) / span) * plotH;

  const gridTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const val = Math.round(minVal + span * t);
    const y = getY(val);
    return { val, y };
  });

  const labelStep = series.length > 7 ? Math.ceil(series.length / 6) : 1;

  return `
    <div class="svg-chart-wrap" data-testid="${escapeHtml(testId)}">
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="Gráfico de tendencia financiera">
        ${gridTicks
          .map(
            (tick) => `
          <line x1="${padLeft}" y1="${tick.y.toFixed(1)}" x2="${width - padRight}" y2="${tick.y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1" />
          <text x="${padLeft - 6}" y="${(tick.y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-soft)" font-size="11">${escapeHtml(formatShortCLP(tick.val))}</text>
        `
          )
          .join('')}

        ${minVal < 0 ? `<line x1="${padLeft}" y1="${getY(0).toFixed(1)}" x2="${width - padRight}" y2="${getY(0).toFixed(1)}" stroke="var(--text-soft)" stroke-width="1.2" />` : ''}

        ${series
          .map((row, idx) => {
            if (idx % labelStep !== 0 && idx !== series.length - 1) return '';
            const x = getX(idx);
            return `<text x="${x.toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="var(--text-soft)" font-size="11">${escapeHtml(shortMonthLabel(row.label))}</text>`;
          })
          .join('')}

        ${lines
          .map((line) => {
            const pts = series.map((row, idx) => ({
              x: getX(idx),
              y: getY(Number(row[line.key]) || 0),
              val: Number(row[line.key]) || 0,
              label: row.label,
            }));
            const polyPoints = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            return `
              ${series.length > 1 ? `<polyline fill="none" stroke="${line.color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${polyPoints}" />` : ''}
              ${pts
                .map(
                  (p) => `
                <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="${line.color}" stroke="var(--surface)" stroke-width="1.5">
                  <title>${escapeHtml(line.label)} (${escapeHtml(p.label)}): ${escapeHtml(formatCLP(p.val))}</title>
                </circle>
              `
                )
                .join('')}
            `;
          })
          .join('')}
      </svg>

      <div class="calendar-legend" style="margin-top: 6px;">
        ${lines
          .map(
            (l) => `
          <span><span class="cal-dot" style="background: ${l.color}; width: 10px; height: 10px;"></span> ${escapeHtml(l.label)}</span>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderGroupedBarChartSVG({
  series = [],
  bars = [],
  emptyMessage = 'Sin datos suficientes para graficar.',
  testId = 'grouped-bar-chart',
} = {}) {
  if (!series.length) {
    return `<p class="field-hint">${escapeHtml(emptyMessage)}</p>`;
  }

  const width = 620;
  const height = 210;
  const padLeft = 58;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allValues = [];
  for (const row of series) {
    for (const b of bars) {
      allValues.push(Number(row[b.key]) || 0);
    }
  }
  const minVal = Math.min(0, ...allValues);
  const maxVal = Math.max(1, ...allValues);
  const span = Math.max(1, maxVal - minVal);
  const getY = (val) => padTop + plotH - ((val - minVal) / span) * plotH;
  const zeroY = getY(0);

  const groupWidth = plotW / series.length;
  const barWidth = Math.max(8, Math.min(24, (groupWidth * 0.72) / Math.max(1, bars.length)));

  const gridTicks = [0, 0.5, 1].map((t) => {
    const val = Math.round(minVal + span * t);
    return { val, y: getY(val) };
  });

  return `
    <div class="svg-chart-wrap" data-testid="${escapeHtml(testId)}">
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="Gráfico comparativo">
        ${gridTicks
          .map(
            (tick) => `
          <line x1="${padLeft}" y1="${tick.y.toFixed(1)}" x2="${width - padRight}" y2="${tick.y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1" />
          <text x="${padLeft - 6}" y="${(tick.y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-soft)" font-size="11">${escapeHtml(formatShortCLP(tick.val))}</text>
        `
          )
          .join('')}

        <line x1="${padLeft}" y1="${zeroY.toFixed(1)}" x2="${width - padRight}" y2="${zeroY.toFixed(1)}" stroke="var(--text-soft)" stroke-width="1" />

        ${series
          .map((row, idx) => {
            const centerX = padLeft + groupWidth * idx + groupWidth / 2;
            const totalBarsW = bars.length * barWidth + (bars.length - 1) * 4;
            const startX = centerX - totalBarsW / 2;

            return `
              <text x="${centerX.toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="var(--text-soft)" font-size="11">${escapeHtml(shortMonthLabel(row.label))}</text>
              ${bars
                .map((b, bIdx) => {
                  const val = Number(row[b.key]) || 0;
                  const yVal = getY(val);
                  const rectY = Math.min(zeroY, yVal);
                  const rectH = Math.max(2, Math.abs(zeroY - yVal));
                  const x = startX + bIdx * (barWidth + 4);
                  return `
                    <rect x="${x.toFixed(1)}" y="${rectY.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${rectH.toFixed(1)}" rx="3" fill="${b.color}">
                      <title>${escapeHtml(b.label)} (${escapeHtml(row.label)}): ${escapeHtml(formatCLP(val))}</title>
                    </rect>
                  `;
                })
                .join('')}
            `;
          })
          .join('')}
      </svg>

      <div class="calendar-legend" style="margin-top: 6px;">
        ${bars
          .map(
            (b) => `
          <span><span class="cal-dot" style="background: ${b.color}; width: 10px; height: 10px;"></span> ${escapeHtml(b.label)}</span>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}
