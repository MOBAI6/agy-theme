/**
 * module: 01-metrics-ring.js
 * 输入框底部极简无边框状态栏 (流速 · TTFT · Ctx 水位与 11px SVG 圆环 · 5 周期总消耗)
 * 新增：点击 Ctx 圆环弹出快捷操作气泡（一键复制 /compact、生成交接摘要提示、打开设置抽屉）
 */
((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { formatTokens, DEFAULT_CONTEXT_LIMIT, ENABLE_RING_QUICK_ACTIONS, ENABLE_SETTINGS_DRAWER } = API;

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

  let ringPopOutsideHandler = null;
  let lastCtxState = { pct: 0, ctx: 0, limit: DEFAULT_CONTEXT_LIMIT, level: 'ok' };

  function closeRingPopover() {
    const pop = document.getElementById('ag-ctx-ring-popover');
    if (pop) pop.classList.remove('ag-open');
  }

  function ensureRingPopover() {
    let pop = document.getElementById('ag-ctx-ring-popover');
    if (pop) return pop;
    pop = document.createElement('div');
    pop.id = 'ag-ctx-ring-popover';
    pop.innerHTML = [
      '<div class="ag-pop-title" id="ag-ring-pop-head">上下文水位</div>',
      '<div class="ag-ring-pop-hint" id="ag-ring-pop-hint"></div>',
      '<button type="button" class="ag-pop-item" data-act="compact"><span>🗜️ 复制 <code>/compact</code></span></button>',
      '<button type="button" class="ag-pop-item" data-act="handoff"><span>📝 复制交接摘要指令</span></button>',
      ENABLE_SETTINGS_DRAWER
        ? '<div class="ag-pop-sep"></div><button type="button" class="ag-pop-item" data-act="settings"><span>⚙️ 打开主题微调面板</span></button>'
        : ''
    ].join('');
    document.body.appendChild(pop);

    pop.querySelectorAll('.ag-pop-item').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const act = btn.getAttribute('data-act');
        const label = btn.querySelector('span');
        const origHtml = label ? label.innerHTML : '';
        if (act === 'compact') {
          await API.copyToClipboard('/compact');
          if (label) label.textContent = '✓ 已复制 /compact，粘贴发送即可';
        } else if (act === 'handoff') {
          await API.copyToClipboard(
            '请用精炼中文总结当前会话已完成的改动、关键决策、剩余待办与涉及文件路径，方便我新开对话无缝继续。'
          );
          if (label) label.textContent = '✓ 已复制交接指令';
        } else if (act === 'settings') {
          closeRingPopover();
          if (typeof API.openSettingsDrawer === 'function') API.openSettingsDrawer();
          return;
        }
        setTimeout(() => {
          if (label && label.isConnected) label.innerHTML = origHtml;
          closeRingPopover();
        }, 1200);
      });
    });

    ringPopOutsideHandler = (e) => {
      if (!pop.classList.contains('ag-open')) return;
      const ringEl = document.getElementById('ag-ctx-progress-ring');
      if (pop.contains(e.target) || (ringEl && ringEl.contains(e.target))) return;
      closeRingPopover();
    };
    document.addEventListener('click', ringPopOutsideHandler);
    return pop;
  }

  function openRingPopover(anchorEl) {
    const pop = ensureRingPopover();
    const { pct, ctx: used, limit, level } = lastCtxState;
    const head = pop.querySelector('#ag-ring-pop-head');
    const hint = pop.querySelector('#ag-ring-pop-hint');
    const limitStr = limit >= 1000000 ? `${limit / 1000000}M` : `${Math.round(limit / 1000)}k`;
    if (head) head.textContent = `上下文水位 · ${Math.round(pct)}% (${formatTokens(used)}/${limitStr})`;
    if (hint) {
      hint.textContent =
        level === 'crit'
          ? '已接近上限，建议立即 /compact 或新开对话防止失忆。'
          : level === 'warn'
          ? '水位偏高（≥75%），可提前压缩上下文以保持响应速度。'
          : level === 'mid'
          ? '水位适中，当前可继续正常对话。'
          : '空间充裕，缓存命中良好。';
      hint.setAttribute('data-level', level);
    }
    const r = anchorEl.getBoundingClientRect();
    const popW = 248;
    const left = Math.min(Math.max(8, r.left - popW / 2 + r.width / 2), window.innerWidth - popW - 8);
    const bottom = Math.max(8, window.innerHeight - r.top + 8);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.bottom = `${Math.round(bottom)}px`;
    pop.style.top = 'auto';
    pop.classList.toggle('ag-open');
  }

  function syncContextProgressRing(pct, ctxUsed, resolvedLimit) {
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
    lastCtxState = { pct: widthPct, ctx: ctxUsed || 0, limit: resolvedLimit || DEFAULT_CONTEXT_LIMIT, level };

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

    if (ENABLE_RING_QUICK_ACTIONS) {
      ring.classList.add('ag-ring-interactive');
      ring.title = `上下文水位 ${Math.round(widthPct)}% · 点击快捷压缩 / 交接`;
      if (ring.dataset.agBound !== '1') {
        ring.dataset.agBound = '1';
        ring.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          openRingPopover(ring);
        });
      }
    } else {
      ring.classList.remove('ag-ring-interactive');
      ring.removeAttribute('title');
    }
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
    const g = last.global;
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
        `<span id="ag-quota-badge" title="点击切换统计周期 (今日/本周/本月/今年/累积)">`,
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

    syncContextProgressRing(ctxPct, ctxUsed, resolvedLimit);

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
    if (ringPopOutsideHandler) document.removeEventListener('click', ringPopOutsideHandler);
    const pop = document.getElementById('ag-ctx-ring-popover');
    if (pop) pop.remove();
    const ring = document.getElementById('ag-ctx-progress-ring');
    if (ring) ring.remove();
    const legacyTrack = document.getElementById('ag-ctx-progress-track');
    if (legacyTrack) legacyTrack.remove();
  });
})(window.__AG_PATCH_CTX__);
