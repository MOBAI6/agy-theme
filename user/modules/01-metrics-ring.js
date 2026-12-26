/**
 * module: 01-metrics-ring.js
 * 输入框底部极简无边框状态栏 (流速 · TTFT · Ctx 水位与 11px SVG 圆环 · 5 周期总消耗)
 * 仅保留悬停 Tooltip 详情，点击圆环不弹出气泡。
 */
((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { formatTokens, DEFAULT_CONTEXT_LIMIT } = API;

  const QUOTA_MODES = [
    { id: 'today', label: '今日' },
    { id: 'week', label: '本周' },
    { id: 'month', label: '本月' },
    { id: 'year', label: '今年' },
    { id: 'all', label: '累积' }
  ];

  let bottomQuotaMode = 'today';
  try {
    const saved = localStorage.getItem('ag_quota_period');
    if (saved && QUOTA_MODES.some((m) => m.id === saved)) {
      bottomQuotaMode = saved;
    }
  } catch {}

  function getEffectiveQuotaMode() {
    try {
      const saved = localStorage.getItem('ag_quota_period');
      if (saved && QUOTA_MODES.some((m) => m.id === saved)) {
        bottomQuotaMode = saved;
      }
    } catch {}
    return bottomQuotaMode;
  }

  function syncContextProgressRing(pct) {
    const textEl = document.getElementById('ag-live-metrics-text');
    if (!textEl) return;
    const ctxSpan = Array.from(textEl.querySelectorAll(':scope > span')).find((el) =>
      /^Ctx\s/.test(el.textContent || '')
    );
    if (!ctxSpan) return;

    let ring = document.getElementById('ag-ctx-progress-ring');
    const anchorChanged = !ring || ring.previousElementSibling !== ctxSpan;
    if (!ring) {
      ring = document.createElement('span');
      ring.id = 'ag-ctx-progress-ring';
      ring.innerHTML = '<span id="ag-ctx-ring-svg"></span>';
    }
    if (anchorChanged) {
      ctxSpan.insertAdjacentElement('afterend', ring);
    }

    const widthPct = Math.min(100, Math.max(0, pct || 0));
    const level = widthPct >= 90 ? 'crit' : widthPct >= 75 ? 'warn' : widthPct >= 55 ? 'mid' : 'ok';

    const svgBox = ring.querySelector('#ag-ctx-ring-svg');
    if (!svgBox) return;
    const clamped = Math.min(99.5, widthPct);
    const color =
      level === 'crit'
        ? 'var(--ag-ring-crit, #dc2626)'
        : level === 'warn'
        ? 'var(--ag-ring-warn, #d97706)'
        : level === 'mid'
        ? 'var(--ag-ring-mid, #0e7490)'
        : 'var(--ag-ring-ok, #4f7a5a)';
    const svg =
      '<svg viewBox="0 0 36 36" width="11" height="11" shape-rendering="geometricPrecision">' +
      '<circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" stroke-opacity="0.16" stroke-width="4"/>' +
      '<circle cx="18" cy="18" r="15.5" fill="none" stroke="' +
      color +
      '" stroke-width="4" stroke-linecap="round" ' +
      'stroke-dasharray="' +
      ((clamped / 100) * 97.39).toFixed(2) +
      ' 97.39" transform="rotate(-90 18 18)" ' +
      'style="transition: stroke-dasharray 0.35s cubic-bezier(0.22,1,0.36,1), stroke 0.3s ease"/>' +
      (widthPct >= 99.5
        ? '<circle cx="18" cy="18" r="15.5" fill="none" stroke="' + color + '" stroke-width="4"/>'
        : '') +
      '</svg>';
    if (svgBox.__ag_ring_sig !== svg) {
      svgBox.__ag_ring_sig = svg;
      svgBox.innerHTML = svg;
    }
    if (ring.getAttribute('data-level') !== level) ring.setAttribute('data-level', level);

    // 点击圆环不弹出菜单，仅保留悬停状态栏展示 Tooltip
    ring.classList.remove('ag-ring-interactive');
    ring.removeAttribute('title');
    const oldPop = document.getElementById('ag-ctx-ring-popover');
    if (oldPop) oldPop.remove();
  }

  function updateTooltipActivePeriod(modeId) {
    const tt = document.getElementById('ag-live-metrics-tooltip');
    if (!tt) return;
    const rows = tt.querySelectorAll('.ag-tt-grid .ag-tt-tr');
    if (!rows || rows.length === 0) return;
    const modeObj = QUOTA_MODES.find((m) => m.id === modeId) || QUOTA_MODES[0];
    rows.forEach((row) => {
      const perSpan = row.querySelector('.ag-tt-c-per');
      if (!perSpan) return;
      const text = (perSpan.textContent || '').trim();
      const matched = QUOTA_MODES.find((m) => m.label === text);
      if (matched) row.setAttribute('data-ag-period', matched.id);
      if (text === modeObj.label) {
        row.classList.add('ag-tt-active-period');
      } else {
        row.classList.remove('ag-tt-active-period');
      }
    });
  }

  function selectQuotaMode(nextModeId) {
    if (!QUOTA_MODES.some((m) => m.id === nextModeId)) return;
    bottomQuotaMode = nextModeId;
    try {
      localStorage.setItem('ag_quota_period', bottomQuotaMode);
    } catch {}
    const textEl = document.getElementById('ag-live-metrics-text');
    if (textEl) textEl.removeAttribute('data-ag-sig');
    syncBottomMetrics();
    updateTooltipActivePeriod(bottomQuotaMode);
  }

  function bindTooltipPeriodClicks(tt) {
    if (!tt) return;
    const rows = tt.querySelectorAll('.ag-tt-grid .ag-tt-tr');
    rows.forEach((row) => {
      const perSpan = row.querySelector('.ag-tt-c-per');
      if (!perSpan) return;
      const label = (perSpan.textContent || '').trim();
      const modeObj = QUOTA_MODES.find((m) => m.label === label);
      if (!modeObj) return;
      row.setAttribute('data-ag-period', modeObj.id);
      if (row.getAttribute('data-ag-period-bound') !== '1') {
        row.setAttribute('data-ag-period-bound', '1');
        row.addEventListener('click', (e) => {
          e.stopPropagation();
          selectQuotaMode(modeObj.id);
        });
      }
    });
    updateTooltipActivePeriod(getEffectiveQuotaMode());
  }
  window.__ag_on_tooltip_rendered = bindTooltipPeriodClicks;

  function bindQuotaBadgeClick(badgeEl) {
    if (!badgeEl || badgeEl.getAttribute('data-ag-bound') === '1') return;
    badgeEl.setAttribute('data-ag-bound', '1');
    badgeEl.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const idx = QUOTA_MODES.findIndex((m) => m.id === bottomQuotaMode);
      const nextMode = QUOTA_MODES[(idx + 1) % QUOTA_MODES.length].id;
      selectQuotaMode(nextMode);
    });
  }

  function syncBottomMetrics() {
    const tt = document.getElementById('ag-live-metrics-tooltip');
    if (tt && tt.style.top && tt.style.top !== 'auto') {
      tt.style.removeProperty('top');
      tt.style.top = 'auto';
      tt.style.height = 'auto';
    }

    const pill = document.getElementById('ag-live-metrics-pill');
    const textEl = document.getElementById('ag-live-metrics-text');
    if (!pill || !textEl) return;

    const last = window.__ag_last_metrics;
    if (!last || !last.hasData) return;

    const lastGen = last.lastGen;
    const g = last.globalStats || last.global;
    const tps = lastGen?.tps ?? 0;
    const ttft = lastGen?.ttft ?? 0;
    const ctxUsed = lastGen?.ctx ?? 0;
    const resolvedLimit = lastGen?.resolvedContextLimit || DEFAULT_CONTEXT_LIMIT;
    const limitKStr =
      resolvedLimit >= 1000000 ? `${resolvedLimit / 1000000}M` : `${Math.round(resolvedLimit / 1000)}k`;
    const ctxPct = lastGen?.ctxPct ?? 0;
    const ctxClass = ctxPct >= 90 ? 'ag-ctx-crit' : ctxPct >= 75 ? 'ag-ctx-warn' : 'ag-ctx-ok';

    const effectiveMode = getEffectiveQuotaMode();
    const curModeObj = QUOTA_MODES.find((m) => m.id === effectiveMode) || QUOTA_MODES[0];
    let quotaHtml = '';
    let totalTok = 0;
    if (g) {
      const curData = g[effectiveMode] || g.today;
      if (curData) {
        totalTok = (curData.inTok || 0) + (curData.outTok || 0) + (curData.cacheRead || 0);
      }
      quotaHtml = [
        `<span class="ag-sep">·</span>`,
        `<span id="ag-quota-badge" class="ag-quota-badge" title="点击切换统计周期 (今日/本周/本月/今年/累积)">`,
        `  <span class="ag-quota-label">${curModeObj.label}</span>`,
        `  <span class="ag-quota-val">${formatTokens(totalTok)}</span>`,
        `  <span class="ag-quota-arrow">▾</span>`,
        `</span>`
      ].join('');
    }

    const sig = `${tps}:${ttft}:${ctxUsed}:${limitKStr}:${ctxPct}:${effectiveMode}:${totalTok}`;
    if (textEl.getAttribute('data-ag-sig') !== sig) {
      textEl.setAttribute('data-ag-sig', sig);
      const html = [
        `<span>${tps > 0 ? `${tps} tok/s` : '-- tok/s'}</span>`,
        `<span class="ag-sep">·</span>`,
        `<span>TTFT ${ttft > 0 ? `${ttft}s` : '--'}</span>`,
        `<span class="ag-sep">·</span>`,
        `<span>Ctx ${formatTokens(ctxUsed)}/${limitKStr} <span class="${ctxClass}">(${ctxPct}%)</span></span>`,
        quotaHtml
      ].join('');
      if (textEl.innerHTML !== html) textEl.innerHTML = html;
      const badgeEl = textEl.querySelector('#ag-quota-badge');
      if (badgeEl) bindQuotaBadgeClick(badgeEl);
    }

    syncContextProgressRing(ctxPct);

    const ttEl = document.getElementById('ag-live-metrics-tooltip');
    if (ttEl) {
      bindTooltipPeriodClicks(ttEl);
    } else {
      updateTooltipActivePeriod(effectiveMode);
    }
  }

  window.__ag_custom_render_text = function (payload) {
    if (!payload || !payload.hasData) return;
    window.__ag_last_metrics = payload;
    syncBottomMetrics();
  };

  API.syncBottomMetrics = syncBottomMetrics;
  ctx.onCleanup(() => {
    const pop = document.getElementById('ag-ctx-ring-popover');
    if (pop) pop.remove();
    const ring = document.getElementById('ag-ctx-progress-ring');
    if (ring) ring.remove();
    const legacyTrack = document.getElementById('ag-ctx-progress-track');
    if (legacyTrack) legacyTrack.remove();
  });
})(window.__AG_PATCH_CTX__);
