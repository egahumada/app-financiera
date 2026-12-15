const PLAN_TABS = [
  { id: 'deudas', label: 'Deudas' },
  { id: 'ahorro', label: 'Ahorro' },
  { id: 'recurrentes', label: 'Recurrentes' },
  { id: 'calendario', label: 'Calendario' },
  { id: 'proyeccion', label: 'Proyección' },
  { id: 'cierres', label: 'Cierres' },
  { id: 'informes', label: 'Informes' },
];

export function renderPlanSubnav(activePlanTab = 'deudas') {
  return `
    <div class="filter-pills plan-subnav" role="tablist" aria-label="Módulos de planificación financiera" data-testid="plan-subnav">
      ${PLAN_TABS.map(
        (t) => `
        <button
          type="button"
          class="pill-btn ${activePlanTab === t.id ? 'is-active' : ''}"
          data-action="go-plan-tab"
          data-plan-tab="${t.id}"
          data-testid="plan-tab-${t.id}"
        >
          ${t.label}
        </button>
      `
      ).join('')}
    </div>
  `;
}
