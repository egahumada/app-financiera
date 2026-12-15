// Exportación de informes financieros a CSV (UTF-8 BOM) y Excel (.xlsx sin dependencias).

import { formatDateCL } from './dates.js';

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[;"\r\n,]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvRow(cells) {
  return cells.map(escapeCsvCell).join(';');
}

export function buildReportCSV(report) {
  const lines = [];
  lines.push(csvRow(['Mi Control Financiero — Informe', report.periodLabel]));
  lines.push(csvRow(['Tipo', report.mode === 'annual' ? 'Anual' : 'Mensual', 'Generado', formatDateCL(report.generatedAt)]));
  lines.push('');

  lines.push(csvRow(['RESUMEN GENERAL (CLP)']));
  lines.push(csvRow(['Concepto', 'Monto CLP']));
  lines.push(csvRow(['Ingresos totales', report.totals.totalIncome]));
  lines.push(csvRow(['Gastos diarios', report.totals.totalExpenses]));
  lines.push(csvRow(['Cuentas del período', report.totals.totalBills]));
  lines.push(csvRow(['Pagos de deudas', report.totals.totalDebtPayments]));
  lines.push(csvRow(['Aportes a ahorro', report.totals.totalSavingsDeposits]));
  lines.push(csvRow(['Retiros de ahorro', report.totals.totalSavingsWithdrawals]));
  lines.push(csvRow(['Ahorro neto', report.totals.netSavings]));
  lines.push(csvRow(['Total egresos (gastos + cuentas + deudas)', report.totals.totalOutflows]));
  lines.push(csvRow(['Resultado neto', report.totals.netBalance]));
  lines.push('');

  lines.push(csvRow(['COMPARACIÓN MENSUAL']));
  lines.push(csvRow(['Mes', 'Ingresos', 'Gastos diarios', 'Cuentas', 'Pagos deudas', 'Ahorro neto', 'Resultado neto']));
  for (const row of report.monthlySeries || []) {
    lines.push(
      csvRow([
        row.label,
        row.income,
        row.expenses,
        row.bills,
        row.debtPayments,
        row.netSavings,
        row.netBalance,
      ])
    );
  }
  lines.push('');

  lines.push(csvRow(['DISTRIBUCIÓN DE GASTOS POR CATEGORÍA']));
  lines.push(csvRow(['Categoría', 'Cantidad', 'Monto CLP', 'Porcentaje %']));
  for (const cat of report.expenseByCategory || []) {
    lines.push(csvRow([cat.category, cat.count, cat.total, cat.percentage]));
  }
  lines.push('');

  lines.push(csvRow(['EVOLUCIÓN DE DEUDAS']));
  lines.push(csvRow(['Institución', 'Descripción', 'Tipo', 'Monto original', 'Pagado en período', 'Pagado total', 'Saldo pendiente', 'Cuotas pagadas', 'Cuotas totales', 'Estado']));
  for (const d of report.debtEvolution?.items || []) {
    lines.push(
      csvRow([
        d.institution,
        d.description,
        d.debt_type,
        d.original_amount,
        d.paidInPeriod,
        d.totalPaid,
        d.remaining_balance,
        d.paid_installments,
        d.total_installments || 0,
        d.effectiveStatus === 'closed' ? 'Cerrada' : 'Activa',
      ])
    );
  }
  lines.push('');

  lines.push(csvRow(['EVOLUCIÓN DE METAS DE AHORRO']));
  lines.push(csvRow(['Meta', 'Objetivo CLP', 'Ahorrado actual', 'Falta CLP', 'Avance %', 'Aportes período', 'Retiros período', 'Fecha objetivo', 'Estado']));
  for (const g of report.savingsEvolution?.items || []) {
    lines.push(
      csvRow([
        g.name,
        g.target_amount,
        g.currentAmount,
        g.remainingAmount,
        g.progressPercentage,
        g.depositsInPeriod,
        g.withdrawalsInPeriod,
        formatDateCL(g.target_date),
        g.effectiveStatus === 'completed' ? 'Completada' : 'En progreso',
      ])
    );
  }
  lines.push('');

  lines.push(csvRow(['MOVIMIENTOS DEL PERÍODO']));
  lines.push(csvRow(['Fecha', 'Tipo', 'Categoría', 'Título', 'Descripción', 'Medio de pago', 'Monto CLP']));
  for (const m of report.movementsInPeriod || []) {
    lines.push(
      csvRow([
        formatDateCL(m.date),
        m.typeLabel,
        m.category,
        m.title,
        m.description,
        m.paymentMethod || '',
        m.sign * m.amount,
      ])
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

// ---------------------------------------------------------------------------
// Generador minimalista de Excel .xlsx (OpenXML + ZIP STORE con CRC32)
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

function colIndexToLetter(colIdx) {
  let num = colIdx + 1;
  let letters = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters;
}

function buildWorksheetXml(rows) {
  const rowXml = rows
    .map((cells, rIdx) => {
      const rowNum = rIdx + 1;
      const cellXml = (cells || [])
        .map((val, cIdx) => {
          if (val === null || val === undefined || val === '') return '';
          const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            const styleAttr = rIdx === 0 ? ' s="1"' : '';
            return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
          }
          const styleAttr = rIdx === 0 ? ' s="1"' : '';
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`;
        })
        .filter(Boolean)
        .join('');
      return `<row r="${rowNum}">${cellXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetData>${rowXml}</sheetData>` +
    `</worksheet>`;
}

function buildZipStore(entries) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Compression: STORE (0)
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5421, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); // UTF-8
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);
  return output;
}

export function buildReportXLSX(report) {
  const sheets = [
    {
      name: 'Resumen',
      rows: [
        ['Indicador', 'Valor', 'Período'],
        ['Ingresos totales (CLP)', report.totals.totalIncome, report.periodLabel],
        ['Gastos diarios (CLP)', report.totals.totalExpenses, report.periodLabel],
        ['Cuentas del período (CLP)', report.totals.totalBills, report.periodLabel],
        ['Pagos de deudas (CLP)', report.totals.totalDebtPayments, report.periodLabel],
        ['Aportes a ahorro (CLP)', report.totals.totalSavingsDeposits, report.periodLabel],
        ['Retiros de ahorro (CLP)', report.totals.totalSavingsWithdrawals, report.periodLabel],
        ['Ahorro neto (CLP)', report.totals.netSavings, report.periodLabel],
        ['Egresos totales (CLP)', report.totals.totalOutflows, report.periodLabel],
        ['Resultado neto (CLP)', report.totals.netBalance, report.periodLabel],
      ],
    },
    {
      name: 'Mensual',
      rows: [
        ['Mes', 'Ingresos', 'Gastos diarios', 'Cuentas', 'Pagos deudas', 'Ahorro neto', 'Resultado neto'],
        ...(report.monthlySeries || []).map((row) => [
          row.label,
          row.income,
          row.expenses,
          row.bills,
          row.debtPayments,
          row.netSavings,
          row.netBalance,
        ]),
      ],
    },
    {
      name: 'Categorias',
      rows: [
        ['Categoría', 'Cantidad', 'Monto CLP', 'Porcentaje %'],
        ...(report.expenseByCategory || []).map((c) => [
          c.category,
          c.count,
          c.total,
          c.percentage,
        ]),
      ],
    },
    {
      name: 'Deudas',
      rows: [
        ['Institución', 'Descripción', 'Tipo', 'Monto original', 'Pagado período', 'Pagado total', 'Saldo pendiente', 'Cuotas pagadas', 'Cuotas totales', 'Estado'],
        ...(report.debtEvolution?.items || []).map((d) => [
          d.institution,
          d.description,
          d.debt_type,
          d.original_amount,
          d.paidInPeriod,
          d.totalPaid,
          d.remaining_balance,
          d.paid_installments,
          d.total_installments || 0,
          d.effectiveStatus === 'closed' ? 'Cerrada' : 'Activa',
        ]),
      ],
    },
    {
      name: 'Ahorro',
      rows: [
        ['Meta', 'Objetivo CLP', 'Ahorrado actual', 'Falta CLP', 'Avance %', 'Aportes período', 'Retiros período', 'Fecha objetivo', 'Estado'],
        ...(report.savingsEvolution?.items || []).map((g) => [
          g.name,
          g.target_amount,
          g.currentAmount,
          g.remainingAmount,
          g.progressPercentage,
          g.depositsInPeriod,
          g.withdrawalsInPeriod,
          formatDateCL(g.target_date),
          g.effectiveStatus === 'completed' ? 'Completada' : 'En progreso',
        ]),
      ],
    },
    {
      name: 'Movimientos',
      rows: [
        ['Fecha', 'Tipo', 'Categoría', 'Título', 'Descripción', 'Medio de pago', 'Monto CLP'],
        ...(report.movementsInPeriod || []).map((m) => [
          formatDateCL(m.date),
          m.typeLabel,
          m.category,
          m.title,
          m.description,
          m.paymentMethod || '',
          m.sign * m.amount,
        ]),
      ],
    },
  ];

  const sheetFiles = sheets.map((s, idx) => ({
    name: `xl/worksheets/sheet${idx + 1}.xml`,
    content: buildWorksheetXml(s.rows),
  }));

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    sheets
      .map(
        (_, idx) =>
          `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('') +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    sheets
      .map(
        (s, idx) =>
          `<sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
      )
      .join('') +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    sheets
      .map(
        (_, idx) =>
          `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
      )
      .join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2">` +
    `<font><sz val="11"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="11"/><name val="Calibri"/></font>` +
    `</fonts>` +
    `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
    `</cellXfs>` +
    `</styleSheet>`;

  return buildZipStore([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    ...sheetFiles,
  ]);
}


export function buildClosureCSV(closure) {
  const s = closure?.snapshot || closure;
  const lines = [];
  lines.push(csvRow(['Mi Control Financiero — Cierre Mensual', s.label || s.monthKey]));
  lines.push(csvRow(['Generado', formatDateCL(s.generatedAt || closure.closed_at)]));
  lines.push('');

  lines.push(csvRow(['RESUMEN DE CIERRE (CLP)']));
  lines.push(csvRow(['Concepto', 'Monto CLP']));
  lines.push(csvRow(['Total ingresos', s.totalIncome]));
  lines.push(csvRow(['Gastos diarios', s.totalDailyExpenses]));
  lines.push(csvRow(['Cuentas del período', s.totalBillsCommitments]));
  lines.push(csvRow(['Pagos de deudas', s.totalDebtPayments]));
  lines.push(csvRow(['Total gastos y compromisos', s.totalExpensesAndCommitments]));
  lines.push(csvRow(['Diferencia ingresos - gastos', s.incomeMinusExpenses]));
  lines.push(csvRow(['Ahorro neto del período', s.netSavings]));
  lines.push('');

  lines.push(csvRow(['GASTOS POR CATEGORÍA']));
  lines.push(csvRow(['Categoría', 'Cantidad', 'Monto CLP', 'Porcentaje %']));
  for (const c of s.expenseByCategory || []) {
    lines.push(csvRow([c.category, c.count, c.total, c.percentage]));
  }
  lines.push('');

  lines.push(csvRow(['PRESUPUESTOS EXCEDIDOS']));
  lines.push(csvRow(['Categoría', 'Presupuestado', 'Gastado', 'Exceso CLP', 'Uso %']));
  for (const b of s.exceededBudgets || []) {
    lines.push(csvRow([b.category, b.budgetAmount, b.spentAmount, b.excessAmount, b.usagePercentage]));
  }
  lines.push('');

  lines.push(csvRow(['DEUDAS Y COMPROMISOS PENDIENTES']));
  lines.push(csvRow(['Tipo', 'Detalle', 'Monto / Saldo CLP']));
  for (const pb of s.pendingBills || []) {
    lines.push(csvRow(['Cuenta pendiente', `${pb.name} (${formatDateCL(pb.dueDate)})`, pb.budgetedAmount]));
  }
  for (const pd of s.pendingDebts || []) {
    lines.push(csvRow(['Deuda activa', `${pd.institution} - ${pd.description}`, pd.remainingBalance]));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildClosureXLSX(closure) {
  const s = closure?.snapshot || closure;
  const sheets = [
    {
      name: 'Cierre',
      rows: [
        ['Concepto', 'Monto CLP', 'Período'],
        ['Total ingresos', s.totalIncome, s.label],
        ['Gastos diarios', s.totalDailyExpenses, s.label],
        ['Cuentas del período', s.totalBillsCommitments, s.label],
        ['Pagos de deudas', s.totalDebtPayments, s.label],
        ['Total gastos y compromisos', s.totalExpensesAndCommitments, s.label],
        ['Diferencia ingresos - gastos', s.incomeMinusExpenses, s.label],
        ['Ahorro neto del período', s.netSavings, s.label],
      ],
    },
    {
      name: 'Categorias',
      rows: [
        ['Categoría', 'Cantidad', 'Monto CLP', 'Porcentaje %'],
        ...(s.expenseByCategory || []).map((c) => [c.category, c.count, c.total, c.percentage]),
      ],
    },
    {
      name: 'Excedidos',
      rows: [
        ['Categoría', 'Presupuestado', 'Gastado', 'Exceso CLP', 'Uso %'],
        ...(s.exceededBudgets || []).map((b) => [
          b.category,
          b.budgetAmount,
          b.spentAmount,
          b.excessAmount,
          b.usagePercentage,
        ]),
      ],
    },
    {
      name: 'Pendientes',
      rows: [
        ['Tipo', 'Detalle', 'Monto / Saldo CLP'],
        ...(s.pendingBills || []).map((pb) => [
          'Cuenta pendiente',
          `${pb.name} (${formatDateCL(pb.dueDate)})`,
          pb.budgetedAmount,
        ]),
        ...(s.pendingDebts || []).map((pd) => [
          'Deuda activa',
          `${pd.institution} - ${pd.description}`,
          pd.remainingBalance,
        ]),
      ],
    },
  ];

  const sheetFiles = sheets.map((sh, idx) => ({
    name: `xl/worksheets/sheet${idx + 1}.xml`,
    content: buildWorksheetXml(sh.rows),
  }));

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    sheets
      .map(
        (_, idx) =>
          `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('') +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    sheets
      .map(
        (sh, idx) =>
          `<sheet name="${escapeXml(sh.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
      )
      .join('') +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    sheets
      .map(
        (_, idx) =>
          `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
      )
      .join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>` +
    `</styleSheet>`;

  return buildZipStore([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    ...sheetFiles,
  ]);
}
