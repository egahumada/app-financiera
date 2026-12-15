const ANALYSIS_TABS = [
  { id: 'resumen', label: 'Dashboard e Indicadores' },
  { id: 'gastos', label: 'Análisis Gastos' },
  { id: 'recordatorios', label: 'Recordatorios' },
  { id: 'simulador', label: 'Simulador' },
  { id: 'comparar', label: 'Comparar Meses' },
];

export function renderAnalysisSubnav(activeSubtab = 'resumen') {
  return `
    <div class="filter-pills plan-subnav" role="tablist" aria-label="Módulos de análisis inteligente" data-testid="analysis-subnav">
      ${ANALYSIS_TABS.map(
        (t) => `
        <button
          type="button"
          class="pill-btn ${activeSubtab === t.id ? 'is-active' : ''}"
          data-action="go-analysis-tab"
          data-analysis-tab="${t.id}"
          data-testid="analysis-tab-${t.id}"
        >
          ${t.label}
        </button>
      `
      ).join('')}
    </div>
  `;
}
