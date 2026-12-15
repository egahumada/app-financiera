import {
  ASSISTANT_FAQ_PROMPTS,
  WHAT_IF_PRESETS,
  buildAssistantFinancialContext,
  buildAssistantRecommendations,
  runWhatIfSimulation,
} from '../../domain/assistant.js';
import { formatCLP } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import { renderCharacterSprite, resolveCharacterAnimation } from '../character.js';
import { renderGroupedBarChartSVG, renderTrendLineChartSVG } from '../charts.js';
import { escapeHtml } from '../utils.js';

function renderAssistantChart(chartSpec, chartId) {
  if (!chartSpec || !Array.isArray(chartSpec.series) || chartSpec.series.length === 0) {
    return '';
  }
  if (chartSpec.kind === 'line') {
    return renderTrendLineChartSVG({
      series: chartSpec.series,
      lines: chartSpec.seriesDefs || [],
      testId: chartId,
    });
  }
  return renderGroupedBarChartSVG({
    series: chartSpec.series,
    bars: chartSpec.seriesDefs || [],
    testId: chartId,
  });
}

function resolveHeaderCharacterMood({ activeMessages, isAnalyzing, recommendations, summary }) {
  if (isAnalyzing) return 'thinking';
  const lastReply = [...activeMessages].reverse().find((m) => m.role === 'assistant');
  if (lastReply?.character_state) return lastReply.character_state;
  if (summary?.isDeficit || recommendations.some((r) => r.severity === 'danger')) {
    return 'worried';
  }
  return 'greeting';
}

const COMPACT_MOOD_LABELS = {
  idle: 'En línea',
  greeting: 'Listo para ayudarte',
  thinking: 'Analizando...',
  celebrating: 'Buen avance',
  worried: 'Alerta financiera',
  sleeping: 'En descanso',
};

export function renderAsistenteView({
  state,
  subTab = 'chat',
  activeConversationId = null,
  isAnalyzing = false,
  whatIfInput = {},
} = {}) {
  const context = buildAssistantFinancialContext(state);
  const recommendations = buildAssistantRecommendations(context);
  const conversations = state?.assistantConversations || [];
  const allMessages = state?.assistantMessages || [];

  const activeConv =
    conversations.find((c) => c.id === activeConversationId) || conversations[0] || null;
  const activeMessages = activeConv
    ? allMessages.filter((m) => m.conversation_id === activeConv.id)
    : [];

  const headerMood = resolveHeaderCharacterMood({
    activeMessages,
    isAnalyzing,
    recommendations,
    summary: context.summary,
  });
  const animInfo = resolveCharacterAnimation(headerMood);
  const compactMoodLabel = isAnalyzing
    ? 'Analizando datos...'
    : COMPACT_MOOD_LABELS[animInfo.requestedState] || 'Listo';

  const simResult = runWhatIfSimulation(context, whatIfInput);

  return `
    <section class="card hero-card-anime asistente-compact-header" data-testid="asistente-hero-card">
      <div class="asistente-header-row">
        <div class="asistente-avatar-frame" title="${escapeHtml(animInfo.stateLabel)}">
          ${renderCharacterSprite({
            state: headerMood,
            heightPx: 66,
            testId: 'asistente-character-sprite',
            showBadge: false,
            compact: true,
          })}
        </div>
        <div class="asistente-header-meta">
          <div class="asistente-title-line">
            <h1 class="section-title">Asistente Financiero</h1>
            <span
              class="badge ${
                headerMood === 'worried'
                  ? 'badge-warning'
                  : headerMood === 'celebrating'
                  ? 'badge-paid'
                  : 'badge-primary'
              }"
              ${isAnalyzing ? 'data-testid="assistant-analyzing-indicator"' : ''}
            >
              ${escapeHtml(compactMoodLabel)}
            </span>
          </div>
          <div class="asistente-subline">
            <span>
              ${escapeHtml(context.periodLabel)} · Disponible:
              <strong class="tabular">${escapeHtml(formatCLP(context.summary.availableMoney))}</strong>
            </span>
            <button
              type="button"
              class="btn btn-soft btn-xs"
              data-action="assistant-new-conversation"
              data-testid="btn-assistant-new-conv"
            >
              + Nueva
            </button>
          </div>
        </div>
      </div>
    </section>

    <nav class="subnav-tabs asistente-subnav" aria-label="Secciones del asistente" data-testid="asistente-subnav">
      <button
        type="button"
        class="subnav-pill ${subTab === 'chat' ? 'is-active' : ''}"
        data-action="assistant-subtab"
        data-assistant-subtab="chat"
        data-testid="tab-assistant-chat"
      >
        Conversar
      </button>
      <button
        type="button"
        class="subnav-pill ${subTab === 'whatif' ? 'is-active' : ''}"
        data-action="assistant-subtab"
        data-assistant-subtab="whatif"
        data-testid="tab-assistant-whatif"
      >
        ¿Qué pasaría si...?
      </button>
      <button
        type="button"
        class="subnav-pill ${subTab === 'insights' ? 'is-active' : ''}"
        data-action="assistant-subtab"
        data-assistant-subtab="insights"
        data-testid="tab-assistant-insights"
      >
        Alertas y 30/60/90d
      </button>
      <button
        type="button"
        class="subnav-pill ${subTab === 'history' ? 'is-active' : ''}"
        data-action="assistant-subtab"
        data-assistant-subtab="history"
        data-testid="tab-assistant-history"
      >
        Historial (${conversations.length})
      </button>
    </nav>

    ${
      subTab === 'chat'
        ? `
      <section class="card assistant-chat-card" data-testid="assistant-chat-card">
        <div class="assistant-chat-top">
          <h2 class="section-title" style="font-size: 0.98rem;">
            ${escapeHtml(activeConv?.title || 'Conversación actual')}
          </h2>
          <span class="badge badge-neutral">Solo lectura · CLP</span>
        </div>

        <div class="assistant-messages" data-testid="assistant-messages">
          ${
            activeMessages.length === 0
              ? `
            <article class="assistant-bubble is-assistant">
              <div class="assistant-bubble-head">
                <span class="badge badge-primary">Asistente</span>
                <span class="field-hint">${escapeHtml(context.periodLabel)}</span>
              </div>
              <p class="assistant-bubble-text">
                ¡Hola! Pregúntame por tu saldo disponible, gastos por categoría, deudas prioritarias, próximos pagos, proyecciones a 30/60/90 días o escenarios "¿Qué pasaría si...?".
              </p>
            </article>
          `
              : activeMessages
                  .map((msg, idx) => {
                    if (msg.role === 'user') {
                      return `
                        <article class="assistant-bubble is-user" data-testid="assistant-msg-user">
                          <div class="assistant-bubble-head">
                            <span class="badge badge-neutral">Tú</span>
                          </div>
                          <p class="assistant-bubble-text">${escapeHtml(msg.content)}</p>
                        </article>
                      `;
                    }
                    const meta = msg.metadata || {};
                    const metrics = Array.isArray(meta.metrics) ? meta.metrics : [];
                    const details = Array.isArray(meta.details) ? meta.details : [];
                    const sources = Array.isArray(meta.dataSources) ? meta.dataSources : [];
                    return `
                      <article class="assistant-bubble is-assistant" data-testid="assistant-msg-reply">
                        <div class="assistant-bubble-head">
                          <span class="badge badge-primary">${escapeHtml(meta.title || 'Análisis')}</span>
                          <span class="badge badge-neutral">Datos reales</span>
                        </div>
                        <p class="assistant-bubble-text">${escapeHtml(msg.content)}</p>
                        ${
                          metrics.length
                            ? `
                          <div class="assistant-metrics-grid">
                            ${metrics
                              .map(
                                (m) => `
                              <div class="assistant-metric-pill">
                                <span>${escapeHtml(m.label)}</span>
                                <strong class="tabular">${escapeHtml(m.value)}</strong>
                              </div>
                            `
                              )
                              .join('')}
                          </div>
                        `
                            : ''
                        }
                        ${
                          details.length
                            ? `
                          <ul class="assistant-details-list">
                            ${details.map((d) => `<li>${escapeHtml(d)}</li>`).join('')}
                          </ul>
                        `
                            : ''
                        }
                        ${
                          meta.chartSpec
                            ? `<div style="margin-top: 8px;">${renderAssistantChart(meta.chartSpec, `assistant-chart-${idx}`)}</div>`
                            : ''
                        }
                        ${
                          meta.missingDataNote
                            ? `<p class="field-hint" style="color: var(--warning); margin-top: 4px;">⚠ ${escapeHtml(meta.missingDataNote)}</p>`
                            : ''
                        }
                        ${
                          sources.length
                            ? `<p class="field-hint" style="margin-top: 4px;">Fuentes: ${escapeHtml(sources.join(' · '))}</p>`
                            : ''
                        }
                      </article>
                    `;
                  })
                  .join('')
          }
        </div>

        <form id="assistant-chat-form" class="assistant-composer" data-testid="assistant-chat-form">
          <div class="field" style="flex: 1; margin: 0;">
            <label for="assistant-query-input" class="sr-only">Escribe tu pregunta financiera</label>
            <input
              id="assistant-query-input"
              name="query"
              type="text"
              maxlength="400"
              enterkeyhint="send"
              autocomplete="off"
              placeholder="Pregunta sobre tu dinero, gastos o deudas..."
              required
            />
          </div>
          <button
            type="submit"
            class="btn btn-primary"
            data-testid="btn-assistant-send"
            ${isAnalyzing ? 'disabled' : ''}
          >
            ${isAnalyzing ? 'Analizando...' : 'Enviar'}
          </button>
        </form>
      </section>

      <section class="card assistant-faq-card" data-testid="assistant-faq-card">
        <div class="section-header" style="margin-bottom: 6px;">
          <h2 class="section-title" style="font-size: 0.9rem;">Preguntas sugeridas</h2>
          <span class="field-hint">Toca para preguntar</span>
        </div>
        <div class="assistant-faq-strip">
          ${ASSISTANT_FAQ_PROMPTS.map(
            (q) => `
            <button
              type="button"
              class="quick-chip"
              data-action="assistant-faq"
              data-faq-query="${escapeHtml(q)}"
            >
              ${escapeHtml(q)}
            </button>
          `
          ).join('')}
        </div>
      </section>
    `
        : ''
    }

    ${
      subTab === 'whatif'
        ? `
      <section class="card" data-testid="assistant-whatif-card">
        <div class="section-header">
          <div>
            <h2 class="section-title">Simulador "¿Qué pasaría si...?"</h2>
            <p class="section-subtitle">
              Prueba decisiones antes de tomarlas. Independiente: nunca altera tus datos reales.
            </p>
          </div>
          <button type="button" class="btn btn-soft btn-xs" data-action="assistant-whatif-reset">
            Reiniciar
          </button>
        </div>

        <div class="assistant-faq-strip" style="margin-top: 10px;">
          ${WHAT_IF_PRESETS.map(
            (p) => `
            <button
              type="button"
              class="quick-chip"
              data-action="assistant-whatif-preset"
              data-preset-query="${escapeHtml(p.query)}"
              data-testid="preset-${escapeHtml(p.id)}"
            >
              ${escapeHtml(p.label)}
            </button>
          `
          ).join('')}
        </div>

        <div class="filter-grid" style="margin-top: 12px;">
          <div class="field">
            <label for="wi-expense-cut">Reducir gastos / mes (CLP)</label>
            <input id="wi-expense-cut" type="number" inputmode="numeric" min="0" step="5000" data-whatif-input="expenseReductionAmount" value="${Number(whatIfInput.expenseReductionAmount) || 0}" />
          </div>
          <div class="field">
            <label for="wi-extra-save">Ahorro extra / mes (CLP)</label>
            <input id="wi-extra-save" type="number" inputmode="numeric" min="0" step="5000" data-whatif-input="extraMonthlySavings" value="${Number(whatIfInput.extraMonthlySavings) || 0}" />
          </div>
          <div class="field">
            <label for="wi-debt-prepay">Adelanto deuda único (CLP)</label>
            <input id="wi-debt-prepay" type="number" inputmode="numeric" min="0" step="5000" data-whatif-input="debtPrepaymentAmount" value="${Number(whatIfInput.debtPrepaymentAmount) || 0}" />
          </div>
          <div class="field">
            <label for="wi-income-change">Cambio ingresos / mes (CLP)</label>
            <input id="wi-income-change" type="number" inputmode="numeric" step="10000" data-whatif-input="incomeChangeAmount" value="${Number(whatIfInput.incomeChangeAmount) || 0}" />
          </div>
          <div class="field">
            <label for="wi-onetime-inc">Ingreso extra único (CLP)</label>
            <input id="wi-onetime-inc" type="number" inputmode="numeric" min="0" step="10000" data-whatif-input="oneTimeIncomeAmount" value="${Number(whatIfInput.oneTimeIncomeAmount) || 0}" />
          </div>
          <div class="field">
            <label for="wi-unexpected-exp">Gasto inesperado mes 1 (CLP)</label>
            <input id="wi-unexpected-exp" type="number" inputmode="numeric" min="0" step="10000" data-whatif-input="unexpectedExpenseAmount" value="${Number(whatIfInput.unexpectedExpenseAmount) || 0}" />
          </div>
          <div class="field">
            <label for="wi-horizon">Horizonte simulación</label>
            <select id="wi-horizon" data-whatif-select="horizonMonths">
              ${[3, 6, 12]
                .map(
                  (m) => `<option value="${m}" ${Number(whatIfInput.horizonMonths || 6) === m ? 'selected' : ''}>${m} meses</option>`
                )
                .join('')}
            </select>
          </div>
        </div>
      </section>

      <section class="card" data-testid="assistant-whatif-result">
        <div class="section-header">
          <h2 class="section-title">Resultado simulado (${simResult.horizonMonths} meses)</h2>
          <span class="badge ${simResult.cumulativeImpactCLP >= 0 ? 'badge-paid' : 'badge-warning'}">
            Impacto: ${simResult.cumulativeImpactCLP >= 0 ? '+' : ''}${escapeHtml(formatCLP(simResult.cumulativeImpactCLP))}
          </span>
        </div>

        <div class="kpi-grid" style="margin-top: 10px;">
          <div class="kpi-card">
            <span class="kpi-label">Situación base (${simResult.horizonMonths}m)</span>
            <strong class="kpi-value tabular">${escapeHtml(formatCLP(simResult.currentSnapshot.endBalance))}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Situación simulada</span>
            <strong class="kpi-value tabular" style="color: var(--accent-blue);">${escapeHtml(formatCLP(simResult.simulatedSnapshot.endBalance))}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Impacto mensual flujo</span>
            <strong class="kpi-value tabular">${simResult.monthlyImpactCLP >= 0 ? '+' : ''}${escapeHtml(formatCLP(simResult.monthlyImpactCLP))}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Ahorro extra acumulado</span>
            <strong class="kpi-value tabular" style="color: var(--success);">${escapeHtml(formatCLP(simResult.simulatedSnapshot.cumulativeExtraSavings))}</strong>
          </div>
        </div>

        <div style="margin-top: 12px;">
          ${renderGroupedBarChartSVG({
            series: simResult.series,
            bars: [
              { key: 'baseBalance', label: 'Base actual', color: '#94a3b8' },
              { key: 'simBalance', label: 'Simulado', color: '#38bdf8' },
            ],
            testId: 'assistant-whatif-chart',
          })}
        </div>

        <div style="margin-top: 10px;">
          <strong style="font-size: 0.85rem;">Supuestos utilizados:</strong>
          <ul class="assistant-details-list">
            ${simResult.assumptions.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}
          </ul>
        </div>
      </section>
    `
        : ''
    }

    ${
      subTab === 'insights'
        ? `
      <section class="card" data-testid="assistant-recommendations-card">
        <div class="section-header">
          <div>
            <h2 class="section-title">Recomendaciones fundamentadas</h2>
            <p class="section-subtitle">Oportunidades y alertas calculadas con tus registros reales.</p>
          </div>
          <span class="badge badge-primary">${recommendations.length}</span>
        </div>
        ${
          recommendations.length === 0
            ? '<p class="field-hint" style="margin-top: 8px;">No se detectan riesgos presupuestarios ni alzas críticas en este período.</p>'
            : `
          <div class="item-list" style="margin-top: 10px;">
            ${recommendations
              .map(
                (r) => `
              <article class="item-card">
                <div class="item-top">
                  <div>
                    <h3 class="item-title">${escapeHtml(r.title)}</h3>
                    <div class="item-meta">
                      <span class="badge ${
                        r.severity === 'danger'
                          ? 'badge-overdue'
                          : r.severity === 'warning'
                          ? 'badge-warning'
                          : r.severity === 'success'
                          ? 'badge-paid'
                          : 'badge-primary'
                      }">${escapeHtml(r.certainty)}</span>
                      ${r.estimatedImpactCLP > 0 ? `<span class="tabular">Impacto ref.: ${escapeHtml(formatCLP(r.estimatedImpactCLP))}</span>` : ''}
                    </div>
                  </div>
                </div>
                <p class="item-note"><strong>Qué detecté:</strong> ${escapeHtml(r.detected)}</p>
                <p class="item-note"><strong>Datos usados:</strong> ${escapeHtml(r.dataUsed)}</p>
                <p class="item-note"><strong>Por qué importa:</strong> ${escapeHtml(r.whyImportant)}</p>
                <p class="item-note"><strong>Acción sugerida:</strong> ${escapeHtml(r.suggestedAction)}</p>
              </article>
            `
              )
              .join('')}
          </div>
        `
        }
      </section>

      <section class="card" data-testid="assistant-horizon-card">
        <div class="section-header">
          <div>
            <h2 class="section-title">Proyección de caja: 30, 60 y 90 días</h2>
            <p class="section-subtitle">
              Caja real confirmada hoy: <strong class="tabular">${escapeHtml(formatCLP(context.horizon.realBalance))}</strong>.
              Valores futuros son estimaciones según compromisos y reglas activas.
            </p>
          </div>
        </div>
        <div class="kpi-grid" style="margin-top: 10px;">
          ${(context.horizon.horizons || [])
            .map(
              (h) => `
            <div class="kpi-card">
              <span class="kpi-label">A ${h.days} días (al ${escapeHtml(formatDateCL(h.endDate))})</span>
              <strong class="kpi-value tabular ${h.projectedBalance < 0 ? 'delta-up' : ''}">
                ${escapeHtml(formatCLP(h.projectedBalance))}
              </strong>
              <span class="field-hint">+${escapeHtml(formatCLP(h.expectedIncome))} prev. · -${escapeHtml(formatCLP(h.expectedExpenses))} salidas</span>
            </div>
          `
            )
            .join('')}
        </div>
      </section>
    `
        : ''
    }

    ${
      subTab === 'history'
        ? `
      <section class="card" data-testid="assistant-history-card">
        <div class="section-header">
          <div>
            <h2 class="section-title">Historial de conversaciones</h2>
            <p class="section-subtitle">Protegido por RLS de Supabase por usuario propietario.</p>
          </div>
          <button type="button" class="btn btn-primary btn-xs" data-action="assistant-new-conversation">
            + Nueva
          </button>
        </div>

        ${
          conversations.length === 0
            ? '<p class="field-hint" style="margin-top: 8px;">Aún no guardas conversaciones. Escribe tu primera pregunta en Conversar.</p>'
            : `
          <div class="item-list" style="margin-top: 10px;">
            ${conversations
              .map((conv) => {
                const count = allMessages.filter((m) => m.conversation_id === conv.id).length;
                const isActive = activeConv?.id === conv.id;
                return `
                  <article class="item-card ${isActive ? 'is-selected' : ''}" data-testid="assistant-conv-item">
                    <div class="item-top">
                      <div>
                        <h3 class="item-title">${escapeHtml(conv.title)}</h3>
                        <div class="item-meta">
                          <span>${count} mensaje(s)</span>
                          <span>Actualizada: ${escapeHtml(formatDateCL(conv.updated_at || conv.created_at))}</span>
                        </div>
                      </div>
                      <div style="display: flex; gap: 6px;">
                        <button
                          type="button"
                          class="btn btn-secondary btn-xs"
                          data-action="assistant-select-conversation"
                          data-conversation-id="${escapeHtml(conv.id)}"
                        >
                          Continuar
                        </button>
                        <button
                          type="button"
                          class="btn btn-danger-outline btn-xs"
                          data-action="assistant-delete-conversation"
                          data-conversation-id="${escapeHtml(conv.id)}"
                          data-testid="btn-delete-conv-${escapeHtml(conv.id)}"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
        }
      </section>

      <section class="card" data-testid="assistant-trends-card">
        <div class="section-header">
          <div>
            <h2 class="section-title">Memoria financiera e indicadores históricos</h2>
            <p class="section-subtitle">Tendencias calculadas exclusivamente con períodos reales (no mezcladas con obligaciones futuras).</p>
          </div>
        </div>
        <div class="kpi-grid" style="margin-top: 10px;">
          <div class="kpi-card">
            <span class="kpi-label">Períodos con datos</span>
            <strong class="kpi-value tabular">${context.historicalTrends.periodsAnalyzed}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Ingreso promedio mes</span>
            <strong class="kpi-value tabular">${escapeHtml(formatCLP(context.historicalTrends.avgIncome))}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Egreso promedio mes</span>
            <strong class="kpi-value tabular">${escapeHtml(formatCLP(context.historicalTrends.avgExpenses))}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Ahorro metas acumulado</span>
            <strong class="kpi-value tabular">${escapeHtml(formatCLP(context.savingsSummary.totalAccumulated || 0))}</strong>
          </div>
        </div>
      </section>
    `
        : ''
    }
  `;
}
