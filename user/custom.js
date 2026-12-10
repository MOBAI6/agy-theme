/**
 * user/custom.js — 用户专属前端增强插件
 * 1. 上下文胶囊 512k 压缩进度条
 * 2. 长代码块自动折叠 + 悬浮置顶复制
 * 3. 当前对话一键导出纯净 Markdown（点击复制 / Shift+点击下载 .md）
 */
((ctx) => {
  if (!ctx || window.top !== window) return;

  const CURRENT_INSTANCE_ID = Date.now() + '_' + Math.random();
  window.__ag_active_custom_instance = CURRENT_INSTANCE_ID;

  function isStaleInstance() {
    return window.__ag_active_custom_instance !== CURRENT_INSTANCE_ID;
  }

  const CUSTOM_CFG = ctx.config && ctx.config.customFeatures && typeof ctx.config.customFeatures === 'object'
    ? ctx.config.customFeatures
    : {};
  const ENABLE_TURN_FOOTPRINTS = CUSTOM_CFG.turnFootprints !== false;
  const ENABLE_CODE_COLLAPSE = CUSTOM_CFG.codeCollapse !== false;
  const ENABLE_EXPORT_MARKDOWN = CUSTOM_CFG.exportMarkdown !== false;
  const COLLAPSE_LINE_THRESHOLD = Number(CUSTOM_CFG.codeCollapseLines) > 0 ? Number(CUSTOM_CFG.codeCollapseLines) : 25;
  const COLLAPSE_HEIGHT_THRESHOLD = Number(CUSTOM_CFG.codeCollapseHeight) > 0 ? Number(CUSTOM_CFG.codeCollapseHeight) : 380;

  // ==========================================================================
  // 1. 上下文胶囊 512k 压缩进度条与多时间跨度视图切换 (会话 / 今日 / 本周 / 本月 / 今年 / 累积)
  // ==========================================================================
  // 1. 输入框底部极简无边框状态栏 (流速 · TTFT · 512k 水位 · 周期总消耗)
  // ==========================================================================
  const QUOTA_MODES = [
    { id: 'today', label: '今日' },
    { id: 'week', label: '本周' },
    { id: 'month', label: '本月' },
    { id: 'year', label: '今年' },
    { id: 'all', label: '累积' }
  ];

  let bottomQuotaMode = 'today';
  function getEffectiveQuotaMode() {
    try {
      const saved = localStorage.getItem('ag_quota_period');
      if (saved && QUOTA_MODES.some((m) => m.id === saved)) {
        bottomQuotaMode = saved;
        return saved;
      }
    } catch {}
    return bottomQuotaMode || 'today';
  }

  function formatTokens(n) {
    if (!n || n <= 0) return '0';
    if (n >= 1000000000) return (n / 1000000000).toFixed(2) + 'B';
    if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
    if (n >= 10000) return Math.round(n / 1000) + 'k';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  }

  function removeTopHudPill() {
    const topHud = document.getElementById('ag-top-hud-pill');
    if (topHud) {
      topHud.remove();
    }
  }

  function syncContextProgressBar(pct) {
    const pill = document.getElementById('ag-live-metrics-pill');
    if (!pill) return;

    // 圆环内联嵌入文字流，紧贴 "Ctx xxk/xxxk (xx%)" 百分比右侧（避免行尾，不受 quota 徽章影响）
    const textEl = document.getElementById('ag-live-metrics-text');
    if (!textEl) return;
    const ctxSpan = Array.from(textEl.querySelectorAll(':scope > span')).find(
      (el) => /^Ctx\s/.test(el.textContent || '')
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

    const svgBox = ring.querySelector('#ag-ctx-ring-svg');
    if (!svgBox) return;

    const widthPct = Math.min(100, Math.max(0, pct || 0));
    const level = widthPct >= 90 ? 'crit' : widthPct >= 75 ? 'warn' : widthPct >= 55 ? 'mid' : 'ok';
    const clamped = Math.min(99.5, widthPct);
    const color =
      level === 'crit' ? 'var(--ag-ring-crit, #dc2626)' :
      level === 'warn' ? 'var(--ag-ring-warn, #d97706)' :
      level === 'mid' ? 'var(--ag-ring-mid, #0e7490)' :
      'var(--ag-ring-ok, #4f7a5a)';
    const svg =
      '<svg viewBox="0 0 36 36" width="11" height="11" shape-rendering="geometricPrecision">' +
      '<circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" stroke-opacity="0.16" stroke-width="4"/>' +
      '<circle cx="18" cy="18" r="15.5" fill="none" stroke="' + color + '" stroke-width="4" stroke-linecap="round" ' +
      'stroke-dasharray="' + ((clamped / 100) * 97.39).toFixed(2) + ' 97.39" transform="rotate(-90 18 18)" ' +
      'style="transition: stroke-dasharray 0.35s cubic-bezier(0.22,1,0.36,1), stroke 0.3s ease"/>' +
      (widthPct >= 99.5 ? '<circle cx="18" cy="18" r="15.5" fill="none" stroke="' + color + '" stroke-width="4"/>' : '') +
      '</svg>';
    if (svgBox.__ag_ring_sig !== svg) {
      svgBox.__ag_ring_sig = svg;
      svgBox.innerHTML = svg;
    }
    if (ring.getAttribute('data-level') !== level) ring.setAttribute('data-level', level);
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
      const text = perSpan.textContent.trim();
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
    const rows = tt.querySelectorAll('.ag-tt-grid .ag-tt-tr[data-ag-period]');
    rows.forEach((row) => {
      if (row.hasAttribute('data-ag-period-bound')) return;
      row.setAttribute('data-ag-period-bound', '1');
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const modeId = row.getAttribute('data-ag-period');
        if (modeId) {
          selectQuotaMode(modeId);
        }
      });
    });
    updateTooltipActivePeriod(getEffectiveQuotaMode());
  }

  window.__ag_on_tooltip_rendered = bindTooltipPeriodClicks;

  function bindQuotaBadgeClick(badgeEl) {
    if (!badgeEl || badgeEl.hasAttribute('data-ag-bound')) return;
    badgeEl.setAttribute('data-ag-bound', '1');
    badgeEl.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const curMode = getEffectiveQuotaMode();
      const curIdx = QUOTA_MODES.findIndex((m) => m.id === curMode);
      const nextIdx = (curIdx + 1) % QUOTA_MODES.length;
      selectQuotaMode(QUOTA_MODES[nextIdx].id);
    });
  }

  function syncBottomMetrics() {
    removeTopHudPill();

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
    if (!last || !last.hasData) {
      pill.style.display = 'none';
      return;
    }
    pill.style.display = 'inline-flex';

    const lastGen = last.lastGen;
    const g = last.globalStats;

    const tps = lastGen?.tps ?? 0;
    const ttft = lastGen?.ttft ?? 0;
    const ctx = lastGen?.ctx ?? 0;
    const resolvedLimit = lastGen?.resolvedContextLimit || 512000;
    const limitKStr =
      resolvedLimit >= 1000000
        ? `${resolvedLimit / 1000000}M`
        : `${Math.round(resolvedLimit / 1000)}k`;
    const ctxPct = lastGen?.ctxPct ?? 0;
    const ctxClass = ctxPct >= 90 ? 'ag-ctx-crit' : ctxPct >= 75 ? 'ag-ctx-warn' : 'ag-ctx-ok';

    // 统计周期用量 (今日 / 本周 / 本月 / 今年 / 累积)，含缓存全额口径
    const effectiveMode = getEffectiveQuotaMode();
    const curModeObj = QUOTA_MODES.find((m) => m.id === effectiveMode) || QUOTA_MODES[0];
    let quotaHtml = '';
    let totalTok = 0;
    if (g) {
      const curData = g[effectiveMode] || g.today;
      totalTok = (curData?.inTok || 0) + (curData?.outTok || 0) + (curData?.cacheRead || 0);
      const isMonday = new Date().getDay() === 1;
      let badgeTitle = `点击切换统计周期 (当前: ${curModeObj.label} ➔ 点击切至下一周期)`;
      if (isMonday && effectiveMode === 'week') {
        badgeTitle += `\n* 注：自然周自周一00:00起算，周一累计与今日相同`;
      }
      quotaHtml = [
        `<span class="ag-sep">·</span>`,
        `<span class="ag-quota-badge" id="ag-quota-badge" role="button" tabindex="0" title="${badgeTitle}">`,
        `  <span class="ag-quota-label">${curModeObj.label}</span>`,
        `  <span class="ag-quota-val">${formatTokens(totalTok)}</span>`,
        `  <span class="ag-quota-arrow">▾</span>`,
        `</span>`
      ].join('');
    }

    // 签名比对：若数据和模式均未变化，直接 0 DOM 操作退出，彻底消除 250ms 轮询导致的 Hover 闪烁
    const sig = `${tps}:${ttft}:${ctx}:${limitKStr}:${ctxPct}:${effectiveMode}:${totalTok}`;
    if (textEl.getAttribute('data-ag-sig') === sig) {
      return;
    }
    textEl.setAttribute('data-ag-sig', sig);

    const html = [
      `<span>${tps > 0 ? `${tps} tok/s` : '-- tok/s'}</span>`,
      `<span class="ag-sep">·</span>`,
      `<span>TTFT ${ttft > 0 ? `${ttft}s` : '--'}</span>`,
      `<span class="ag-sep">·</span>`,
      `<span>Ctx ${formatTokens(ctx)}/${limitKStr} <span class="${ctxClass}">(${ctxPct}%)</span></span>`,
      quotaHtml
    ].join('');

    if (textEl.innerHTML !== html) {
      textEl.innerHTML = html;
    }

    // 单独为徽章绑定点击切换事件
    const badgeEl = textEl.querySelector('#ag-quota-badge');
    if (badgeEl) {
      bindQuotaBadgeClick(badgeEl);
    }

    syncContextProgressBar(ctxPct);
    const ttEl = document.getElementById('ag-live-metrics-tooltip');
    if (ttEl) {
      bindTooltipPeriodClicks(ttEl);
    } else {
      updateTooltipActivePeriod(effectiveMode);
    }
  }

  // 暴露给 core/runtime.js 的核心生命周期钩子，确保后台推送绝不冲刷覆盖用户选中的周期！
  window.__ag_custom_render_text = function (payload, textEl) {
    if (!payload || !payload.hasData) return;
    window.__ag_last_metrics = payload;
    syncBottomMetrics();
  };

  // ==========================================================================
  // 1.3 每轮回复底部的轮次级精准微足迹 (Turn Footprint)
  // ==========================================================================
  function enhanceTurnFootprints() {
    if (!ENABLE_TURN_FOOTPRINTS) {
      document.querySelectorAll('.ag-turn-footprint').forEach((n) => n.remove());
      return;
    }
    const responses = document.querySelectorAll('[data-testid="agent-response"]');
    if (responses.length === 0) return;

    const last = window.__ag_last_metrics;
    const summaries = Array.isArray(last?.turnSummaries) && last.turnSummaries.length > 0 ? last.turnSummaries : null;
    const recent = last?.recentTurns || [];
    if (!summaries && recent.length === 0) return;

    const respArr = Array.from(responses);
    for (let i = 0; i < respArr.length; i++) {
      const card = respArr[i];
      if (!card || !card.isConnected) continue;

      const offsetFromEnd = respArr.length - 1 - i;
      let turn = null;
      let isTurnSummary = false;

      if (summaries) {
        const sIdx = summaries.length - 1 - offsetFromEnd;
        if (sIdx >= 0 && sIdx < summaries.length && summaries[sIdx]) {
          turn = summaries[sIdx];
          isTurnSummary = true;
        }
      } else {
        const turnIndex = recent.length - 1 - offsetFromEnd;
        turn = turnIndex >= 0 && turnIndex < recent.length ? recent[turnIndex] : null;
      }

      if (!turn) {
        const staleFp = card.querySelector('.ag-turn-footprint');
        if (staleFp) staleFp.remove();
        card.removeAttribute('data-ag-fp-sig');
        continue;
      }

      // 增量跳过：已渲染且版本一致则 0 DOM 操作，极大降低打字时的 CPU 开销
      const cardSig = isTurnSummary
        ? `T${turn.turnNo}:${turn.steps}:${turn.outTok}:${turn.tps}`
        : `G${turn.idx}:${turn.outTok}:${turn.tps}`;
      if (card.getAttribute('data-ag-fp-sig') === cardSig) {
        continue;
      }

      let fp = card.querySelector('.ag-turn-footprint');
      if (!fp) {
        fp = document.createElement('div');
        fp.className = 'ag-turn-footprint';
        card.appendChild(fp);
      }

      const cacheRate =
        typeof turn.cacheRate === 'number'
          ? String(turn.cacheRate)
          : turn.ctx > 0
          ? ((turn.cacheRead / turn.ctx) * 100).toFixed(0)
          : '0';
      const stepTag = isTurnSummary && turn.steps > 1 ? ` (${turn.steps}步)` : '';
      const fpText = [
        `<span>⚡ ${formatTokens(turn.outTok)} out${stepTag}</span>`,
        `<span class="ag-fp-sep">·</span>`,
        `<span>${turn.tps > 0 ? `${turn.tps} tok/s` : `${turn.totDur.toFixed(1)}s`}</span>`,
        `<span class="ag-fp-sep">·</span>`,
        `<span>缓存 ${cacheRate}%</span>`
      ].join('');

      if (fp.innerHTML !== fpText) {
        fp.innerHTML = fpText;
        const headLabel = isTurnSummary ? `第 ${turn.turnNo} 轮汇总 (${turn.steps}步调用)` : '本步调用详情';
        fp.title = `${headLabel}：输出 ${turn.outTok.toLocaleString()} (思考 ${turn.thinkTok.toLocaleString()} + 正文 ${turn.respTok.toLocaleString()}) | 耗时 ${turn.totDur.toFixed(1)}s (TTFT ${turn.ttft.toFixed(1)}s) | 新增输入 ${turn.inTok.toLocaleString()} + 缓存 ${turn.cacheRead.toLocaleString()}`;
      }
      card.setAttribute('data-ag-fp-sig', cardSig);
    }
  }

  // ==========================================================================
  // 2. 长代码块自动折叠 + 悬浮置顶复制
  // ==========================================================================
  function countCodeBlockLines(el) {
    const codeLines = el.querySelectorAll('.code-line');
    if (codeLines.length > 0) return codeLines.length;
    const txt = (el.innerText || el.textContent || '').replace(/\n$/, '');
    if (!txt) return 0;
    return txt.split('\n').length;
  }

  function applyCollapseState(block, collapsed, lineCount, headerBar, footerBar) {
    if (collapsed) {
      block.classList.add('ag-code-collapsed');
      block.setAttribute('data-ag-collapsed', '1');
    } else {
      block.classList.remove('ag-code-collapsed');
      block.setAttribute('data-ag-collapsed', '0');
    }
    if (footerBar) {
      footerBar.textContent = collapsed
        ? `▼ 展开全部代码 (共 ${lineCount} 行)`
        : `▲ 收起代码块 (${lineCount} 行)`;
    }
    if (headerBar) {
      const mini = headerBar.querySelector('.ag-code-toggle-mini');
      if (mini) {
        mini.textContent = collapsed ? '展开' : '收起';
      }
    }
  }

  function enhanceCodeBlocks() {
    if (!ENABLE_CODE_COLLAPSE) return;
    const blocks = document.querySelectorAll(
      '[data-markdown-root] .code-block, .prose .code-block, .markdown .code-block'
    );
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (!block || !block.isConnected) continue;

      // 增量跳过：已增强过的代码块直接跳过，0 计算与重排
      if (block.hasAttribute('data-ag-collapsed')) continue;

      const card = block.parentElement;
      const headerBar =
        block.previousElementSibling && block.previousElementSibling.classList.contains('border-b')
          ? block.previousElementSibling
          : null;

      if (card) {
        card.classList.add('ag-code-card-sticky-wrap');
        // 向上解除可能阻断 position: sticky 的 overflow-hidden 包装（仅限当前代码卡片外层）
        if (card.classList.contains('overflow-hidden')) {
          card.style.overflow = 'visible';
        }
      }
      if (headerBar) {
        headerBar.classList.add('ag-sticky-code-header');
      }

      const lineCount = countCodeBlockLines(block);
      const isLong = lineCount >= COLLAPSE_LINE_THRESHOLD || block.scrollHeight >= COLLAPSE_HEIGHT_THRESHOLD;
      if (!isLong) continue;

      let footerBar =
        block.nextElementSibling && block.nextElementSibling.classList.contains('ag-code-collapse-bar')
          ? block.nextElementSibling
          : null;

      if (!footerBar && card) {
        footerBar = document.createElement('button');
        footerBar.type = 'button';
        footerBar.className = 'ag-code-collapse-bar';
        block.after(footerBar);
        footerBar.addEventListener('click', (e) => {
          e.stopPropagation();
          const curCollapsed = block.getAttribute('data-ag-collapsed') === '1';
          block.setAttribute('data-ag-user-toggled', '1');
          applyCollapseState(block, !curCollapsed, countCodeBlockLines(block), headerBar, footerBar);
          if (curCollapsed === false && card.getBoundingClientRect().top < 0) {
            card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        });
      }

      if (headerBar && !headerBar.querySelector('.ag-code-toggle-mini')) {
        const btnGroup = headerBar.lastElementChild;
        if (btnGroup) {
          const miniBtn = document.createElement('button');
          miniBtn.type = 'button';
          miniBtn.className = 'ag-code-toggle-mini';
          miniBtn.title = '折叠 / 展开代码块';
          btnGroup.prepend(miniBtn);
          miniBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const curCollapsed = block.getAttribute('data-ag-collapsed') === '1';
            block.setAttribute('data-ag-user-toggled', '1');
            applyCollapseState(block, !curCollapsed, countCodeBlockLines(block), headerBar, footerBar);
          });
        }
      }

      if (block.getAttribute('data-ag-user-toggled') !== '1') {
        applyCollapseState(block, true, lineCount, headerBar, footerBar);
      } else {
        const curCollapsed = block.getAttribute('data-ag-collapsed') === '1';
        applyCollapseState(block, curCollapsed, lineCount, headerBar, footerBar);
      }
    }

    // 兼容无 .code-block 包装的纯 <pre> 代码块
    const pres = document.querySelectorAll('[data-markdown-root] pre, .prose pre, .markdown pre');
    for (let i = 0; i < pres.length; i++) {
      const pre = pres[i];
      if (!pre || !pre.isConnected || pre.closest('.code-block')) continue;
      pre.classList.add('ag-pre-wrapper');
      if (!pre.querySelector('.ag-pre-sticky-copy')) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'ag-pre-sticky-copy';
        copyBtn.textContent = '复制';
        copyBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const codeEl = pre.querySelector('code') || pre;
          const text = codeEl.innerText || codeEl.textContent || '';
          try {
            await copyToClipboard(text);
            copyBtn.textContent = '已复制 ✓';
            setTimeout(() => {
              if (copyBtn.isConnected) copyBtn.textContent = '复制';
            }, 1400);
          } catch {}
        });
        pre.prepend(copyBtn);
      }
    }
  }

  // ==========================================================================
  // 3. 当前对话一键导出纯净 Markdown
  // ==========================================================================
  async function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {}
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }

  function extractInlineMarkdown(node) {
    if (!node) return '';
    if (node.nodeType === 3) {
      return node.nodeValue || '';
    }
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (tag === 'br') return '\n';
    if (tag === 'button' || node.classList.contains('sr-only') || node.getAttribute('aria-hidden') === 'true') {
      if (node.classList.contains('inline-pill')) {
        return '`' + (node.innerText || '').trim() + '`';
      }
      return '';
    }
    if (tag === 'code') {
      return '`' + (node.textContent || '').replace(/`/g, '\\`') + '`';
    }
    let inner = '';
    for (let i = 0; i < node.childNodes.length; i++) {
      inner += extractInlineMarkdown(node.childNodes[i]);
    }
    if (tag === 'strong' || tag === 'b') return inner ? `**${inner}**` : '';
    if (tag === 'em' || tag === 'i') return inner ? `*${inner}*` : '';
    if (tag === 'del' || tag === 's') return inner ? `~~${inner}~~` : '';
    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      return href ? `[${inner || href}](${href})` : inner;
    }
    return inner;
  }

  function extractCodeBlockMarkdown(cardOrPre) {
    const codeBlock = cardOrPre.classList.contains('code-block')
      ? cardOrPre
      : cardOrPre.querySelector('.code-block');
    if (codeBlock) {
      const header =
        codeBlock.previousElementSibling && codeBlock.previousElementSibling.classList.contains('border-b')
          ? codeBlock.previousElementSibling
          : null;
      const lang = header && header.firstElementChild ? (header.firstElementChild.textContent || '').trim() : '';
      const lines = Array.from(codeBlock.querySelectorAll('.code-line')).map((ln) => ln.textContent || '');
      const body = lines.length > 0 ? lines.join('\n') : codeBlock.innerText || '';
      return `\n\`\`\`${lang}\n${body.replace(/\n+$/, '')}\n\`\`\`\n`;
    }
    const pre = cardOrPre.tagName.toLowerCase() === 'pre' ? cardOrPre : cardOrPre.querySelector('pre');
    if (pre) {
      const clone = pre.cloneNode(true);
      clone.querySelectorAll('.ag-pre-sticky-copy').forEach((n) => n.remove());
      const code = clone.querySelector('code') || clone;
      const cls = code.className || '';
      const langMatch = cls.match(/language-([a-zA-Z0-9_-]+)/);
      const lang = langMatch ? langMatch[1] : '';
      return `\n\`\`\`${lang}\n${(code.textContent || '').replace(/\n+$/, '')}\n\`\`\`\n`;
    }
    return '';
  }

  function tableToMarkdown(table) {
    const rows = Array.from(table.querySelectorAll('tr'));
    if (rows.length === 0) return '';
    const matrix = rows.map((tr) =>
      Array.from(tr.querySelectorAll('th, td')).map((cell) =>
        extractInlineMarkdown(cell).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()
      )
    );
    const colCount = Math.max(...matrix.map((r) => r.length));
    if (colCount === 0) return '';
    const padRow = (r) => {
      const out = r.slice();
      while (out.length < colCount) out.push('');
      return '| ' + out.join(' | ') + ' |';
    };
    const lines = [padRow(matrix[0]), '| ' + Array(colCount).fill('---').join(' | ') + ' |'];
    for (let i = 1; i < matrix.length; i++) {
      lines.push(padRow(matrix[i]));
    }
    return '\n' + lines.join('\n') + '\n';
  }

  function blockNodeToMarkdown(node, listDepth = 0) {
    if (!node) return '';
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1) return '';
    if (
      node.classList.contains('ag-code-collapse-bar') ||
      node.classList.contains('ag-pre-sticky-copy') ||
      node.classList.contains('sr-only')
    ) {
      return '';
    }

    if (node.classList.contains('code-block') || (node.querySelector && node.querySelector(':scope > .code-block'))) {
      return extractCodeBlockMarkdown(node);
    }

    const tag = node.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) {
      const lvl = parseInt(tag[1], 10);
      return `\n${'#'.repeat(lvl)} ${extractInlineMarkdown(node).trim()}\n`;
    }
    if (tag === 'p') {
      const t = extractInlineMarkdown(node).trim();
      return t ? `\n${t}\n` : '';
    }
    if (tag === 'hr') return '\n---\n';
    if (tag === 'pre') return extractCodeBlockMarkdown(node);
    if (tag === 'table') return tableToMarkdown(node);
    if (tag === 'blockquote') {
      const inner = Array.from(node.childNodes)
        .map((c) => blockNodeToMarkdown(c, listDepth))
        .join('')
        .trim();
      return (
        '\n' +
        inner
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n') +
        '\n'
      );
    }
    if (tag === 'ul' || tag === 'ol') {
      const isOrdered = tag === 'ol';
      const items = Array.from(node.children).filter((c) => c.tagName.toLowerCase() === 'li');
      const lines = items.map((li, idx) => {
        const prefix = '  '.repeat(listDepth) + (isOrdered ? `${idx + 1}. ` : '- ');
        let firstLine = '';
        let nested = '';
        for (let i = 0; i < li.childNodes.length; i++) {
          const ch = li.childNodes[i];
          const cTag = ch.nodeType === 1 ? ch.tagName.toLowerCase() : '';
          if (cTag === 'ul' || cTag === 'ol') {
            nested += '\n' + blockNodeToMarkdown(ch, listDepth + 1).replace(/^\n+|\n+$/g, '');
          } else if (cTag === 'p') {
            firstLine += extractInlineMarkdown(ch);
          } else {
            firstLine += extractInlineMarkdown(ch);
          }
        }
        return `${prefix}${firstLine.trim()}${nested}`;
      });
      return `\n${lines.join('\n')}\n`;
    }

    let out = '';
    for (let i = 0; i < node.childNodes.length; i++) {
      out += blockNodeToMarkdown(node.childNodes[i], listDepth);
    }
    return out;
  }

  function extractConversationMarkdown() {
    const rawTitle = (document.title || 'Antigravity 对话记录').replace(/\s+-\s+Antigravity.*$/, '').trim();
    const parts = [`# ${rawTitle}\n`];

    const nodes = document.querySelectorAll('[data-testid="user-message-content"], [data-testid="agent-response"]');
    let turnNum = 0;

    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (el.getAttribute('data-testid') === 'user-message-content') {
        const text = (el.innerText || '').trim();
        if (!text) continue;
        turnNum += 1;
        parts.push(`\n---\n\n## 第 ${turnNum} 轮 · 用户\n\n${text}\n`);
      } else {
        const mdRoots = Array.from(el.querySelectorAll('[data-markdown-root]')).filter(
          (m) => !m.closest('details, [data-testid*="thought"], [data-testid*="tool"]')
        );
        if (mdRoots.length === 0) continue;
        const bodyChunks = mdRoots
          .map((root) => blockNodeToMarkdown(root).replace(/\n{3,}/g, '\n\n').trim())
          .filter(Boolean);
        if (bodyChunks.length === 0) continue;
        parts.push(`\n### 助手回复\n\n${bodyChunks.join('\n\n')}\n`);
      }
    }

    return parts.join('').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  function downloadMarkdownFile(filename, content) {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function ensureExportButton() {
    let btn = document.getElementById('ag-export-md-btn');
    if (!ENABLE_EXPORT_MARKDOWN) {
      if (btn) btn.remove();
      return;
    }
    const isChatPage = window.location.pathname.startsWith('/c/');

    if (!isChatPage) {
      if (btn) btn.style.display = 'none';
      return;
    }

    const moreBtn = document.querySelector('[data-testid="titlebar-more-actions"]');
    if (!moreBtn || !moreBtn.parentElement) return;

    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'ag-export-md-btn';
      btn.type = 'button';
      btn.title = '点击：复制当前对话为纯净 Markdown\nShift + 点击：直接下载 .md 文件';
      btn.innerHTML =
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg><span>导出 MD</span>';

      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const md = extractConversationMarkdown();
        const label = btn.querySelector('span');
        if (e.shiftKey) {
          const safeTitle = (document.title || 'conversation')
            .replace(/\s+-\s+Antigravity.*$/, '')
            .replace(/[\\/:*?"<>|]+/g, '_')
            .trim();
          downloadMarkdownFile(`${safeTitle || 'conversation'}.md`, md);
          btn.setAttribute('data-state', 'ok');
          if (label) label.textContent = '已下载 ✓';
        } else {
          await copyToClipboard(md);
          btn.setAttribute('data-state', 'ok');
          if (label) label.textContent = '已复制 ✓';
        }
        setTimeout(() => {
          if (btn.isConnected) {
            btn.removeAttribute('data-state');
            if (label) label.textContent = '导出 MD';
          }
        }, 1800);
      });

      moreBtn.parentElement.insertBefore(btn, moreBtn);
    } else if (btn.style.display === 'none') {
      btn.style.display = 'inline-flex';
    }
  }

  // ==========================================================================
  // 3.5. 顶部多账号实时状态胶囊与悬浮控制中心 (Top Accounts Monitor & Controller)
  // ==========================================================================
  let isPillHovered = false;
  let isCardHovered = false;
  let isCardPinnedByClick = false;
  let visibilityTimer = null;
  let accountsPollTimer = null;
  let lastAccountsDataSig = '';

  function updateCardPosition() {
    const pill = document.getElementById('ag-top-accounts-pill');
    const card = document.getElementById('ag-top-accounts-card');
    if (!pill || !card) return;
    const rect = pill.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const top = Math.round(rect.bottom + 4);
    let right = Math.round(window.innerWidth - rect.right);
    if (right < 10) right = 10;
    card.style.top = `${top}px`;
    card.style.right = `${right}px`;
  }

  function syncCardVisibility(immediate = false) {
    if (visibilityTimer) {
      clearTimeout(visibilityTimer);
      visibilityTimer = null;
    }

    const card = document.getElementById('ag-top-accounts-card');
    const pill = document.getElementById('ag-top-accounts-pill');
    if (!card || !pill) return;

    const shouldShow = isPillHovered || isCardHovered || isCardPinnedByClick;
    const isVisible = card.classList.contains('ag-visible');

    if (shouldShow) {
      if (immediate) {
        updateCardPosition();
        card.classList.add('ag-visible');
        pill.classList.add('ag-active');
        fetchAccountStatus(true);
      } else if (!isVisible) {
        visibilityTimer = setTimeout(() => {
          visibilityTimer = null;
          updateCardPosition();
          card.classList.add('ag-visible');
          pill.classList.add('ag-active');
          fetchAccountStatus(true);
        }, 40);
      }
    } else {
      if (immediate) {
        card.classList.remove('ag-visible');
        pill.classList.remove('ag-active');
        isCardPinnedByClick = false;
      } else if (isVisible) {
        // 移出缓冲 300ms，在胶囊和卡片间移动绝不闪烁丢焦
        visibilityTimer = setTimeout(() => {
          visibilityTimer = null;
          if (!isPillHovered && !isCardHovered && !isCardPinnedByClick) {
            card.classList.remove('ag-visible');
            pill.classList.remove('ag-active');
          }
        }, 300);
      }
    }
  }

  function formatCountdown(rawDateStr) {
    if (!rawDateStr) return '滚动窗口畅通';
    let targetMs = null;
    const now = Date.now();

    // 1. 原生支持 ISO 8601 UTC 格式 (如 '2026-11-17T12:27:20Z')
    const parsed = Date.parse(rawDateStr);
    if (!isNaN(parsed)) {
      targetMs = parsed;
    } else {
      // 2. 兼容各种常见格式
      const m = rawDateStr.match(/(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
      if (m) {
        targetMs = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime();
      }
    }

    if (!targetMs) return '滚动窗口畅通';

    const diffMs = targetMs - now;
    if (diffMs <= 0) return '即将重置';

    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 60) return `${diffMin}分钟后重置`;

    const hours = Math.floor(diffMin / 60);
    const remainMin = diffMin % 60;
    if (hours < 24) {
      return remainMin > 0 ? `${hours}小时${remainMin}分后重置` : `${hours}小时后重置`;
    }

    const days = Math.floor(hours / 24);
    const remainHours = hours % 24;
    return remainHours > 0 ? `${days}天${remainHours}小时后重置` : `${days}天后重置`;
  }

  async function fetchAccountStatus(force = false) {
    if (document.hidden && !force) return;
    try {
      const res = await fetch('http://127.0.0.1:39200/api/status', {
        headers: { 'Accept': 'application/json' }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !Array.isArray(data.accounts)) return;

      const sig = JSON.stringify(data.accounts);
      if (sig === lastAccountsDataSig && !force) return;
      lastAccountsDataSig = sig;
      renderAccountsData(data);
    } catch {}
  }

  function buildAccountBoxHtml(acc) {
    const emailText = acc.email || `待登录 (${acc.id})`;
    return `
      <div class="ag-account-box" id="ag-acc-box-${acc.id}">
        <div class="ag-acc-head">
          <div class="ag-acc-name-wrap">
            <span class="ag-acc-name">${acc.name || acc.id}</span>
            <span class="ag-acc-role">${emailText}</span>
          </div>
          <span class="ag-acc-badge">就绪</span>
        </div>
        <div class="ag-acc-status-row">
          <span class="ag-status-indicator"></span>
          <span class="ag-acc-task-desc">空闲待命中</span>
        </div>
        <div class="ag-quota-section">
          <div class="ag-quota-item">
            <div class="ag-quota-meta">
              <span class="ag-quota-label">⚡️ 5h 限额余量</span>
              <span class="ag-quota-val ag-q5-val">余 100%</span>
            </div>
            <div class="ag-quota-track"><div class="ag-quota-fill ag-q5-fill" style="width: 100%;"></div></div>
            <div class="ag-quota-subinfo ag-q5-sub">计算倒计时中...</div>
          </div>
          <div class="ag-quota-item">
            <div class="ag-quota-meta">
              <span class="ag-quota-label">📅 周限额余量</span>
              <span class="ag-quota-val ag-qw-val">余 100%</span>
            </div>
            <div class="ag-quota-track"><div class="ag-quota-fill ag-qw-fill" style="width: 100%;"></div></div>
            <div class="ag-quota-subinfo ag-qw-sub">计算倒计时中...</div>
          </div>
          <div class="ag-stat-grid">
            <div class="ag-stat-cell ag-stat-total-cell" title="总消耗 (含上下文缓存)">
              <div class="ag-stat-cell-title">总消耗 (含缓存)</div>
              <div class="ag-stat-cell-val ag-stat-total-val">0</div>
            </div>
            <div class="ag-stat-cell ag-stat-today-cell" title="当日消耗 (含上下文缓存)">
              <div class="ag-stat-cell-title">当日消耗 (含缓存)</div>
              <div class="ag-stat-cell-val ag-stat-today-val">0</div>
            </div>
          </div>
        </div>
        <div class="ag-model-selector-wrap">
          <div class="ag-model-label-row">
            <span class="ag-model-label">默认模型</span>
            <span class="ag-model-saved-hint">✓ 即时生效</span>
          </div>
          <select class="ag-model-select" data-account="${acc.id}"></select>
        </div>
      </div>
    `;
  }

  function bindModelSelectHandlers(container) {
    container.querySelectorAll('.ag-model-select').forEach(select => {
      if (select.dataset.agBound === '1') return;
      select.dataset.agBound = '1';
      select.addEventListener('change', async (e) => {
        e.stopPropagation();
        const accountId = select.getAttribute('data-account');
        const newModel = select.value;
        const box = select.closest('.ag-account-box');
        const hint = box ? box.querySelector('.ag-model-saved-hint') : null;

        try {
          const res = await fetch('http://127.0.0.1:39200/api/set-model', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ account: accountId, model: newModel })
          });
          if (res.ok) {
            if (hint) {
              hint.textContent = '✓ 即时生效';
              hint.classList.add('ag-show');
              setTimeout(() => hint.classList.remove('ag-show'), 1600);
            }
          } else {
            throw new Error('Save failed');
          }
        } catch (err) {
          if (hint) {
            hint.textContent = '✗ 保存失败';
            hint.classList.add('ag-show');
            setTimeout(() => hint.classList.remove('ag-show'), 1600);
          }
        }
      });
    });
  }

  function syncDynamicAccountLayout(accounts) {
    const dotsEl = document.querySelector('#ag-top-accounts-pill .ag-pill-dots');
    const gridEl = document.getElementById('ag-accounts-grid');
    if (!dotsEl || !gridEl) return;

    const targetIds = accounts.map(a => a.id).join(',');
    if (gridEl.getAttribute('data-ag-ids') === targetIds) return;
    gridEl.setAttribute('data-ag-ids', targetIds);

    dotsEl.innerHTML = accounts
      .map(a => `<span class="ag-pill-dot" id="ag-dot-${a.id}" title="${a.name || a.id}"></span>`)
      .join('');
    gridEl.innerHTML = accounts.map(a => buildAccountBoxHtml(a)).join('');
    bindModelSelectHandlers(gridEl);
  }

  function renderAccountsData(data) {
    const accounts = data.accounts || [];
    const models = data.availableModels || [];

    syncDynamicAccountLayout(accounts);

    // 1. 更新顶部微型胶囊指示灯
    let anyRunning = false;
    let runningLabel = '';

    accounts.forEach(acc => {
      const dot = document.getElementById(`ag-dot-${acc.id}`);
      if (dot) {
        dot.classList.remove('ag-dot-running', 'ag-dot-exhausted', 'ag-dot-unauth');
        if (acc.isRunning) {
          dot.classList.add('ag-dot-running');
          anyRunning = true;
          runningLabel = `${acc.shortName} 运行中(${acc.durationText || '0s'})`;
        } else if (acc.loggedIn === false) {
          dot.classList.add('ag-dot-unauth');
        } else if (acc.available === false) {
          dot.classList.add('ag-dot-exhausted');
        }
      }
    });

    const pillLabel = document.getElementById('ag-pill-label');
    if (pillLabel) {
      if (anyRunning) {
        pillLabel.textContent = runningLabel;
      } else {
        const agyAcc = accounts.find(a => a.id === 'agy');
        const loggedInAccounts = accounts.filter(a => a.loggedIn !== false);
        const availAccounts = loggedInAccounts.filter(a => a.available !== false);
        const unauthCount = accounts.length - loggedInAccounts.length;
        const agyRem = agyAcc?.quota?.fiveHour?.remainingPercent ?? 100;
        if (availAccounts.length === 0) {
          pillLabel.textContent = '⛔ 全账号<10% 已耗尽';
        } else if (agyAcc?.available === false) {
          pillLabel.textContent = `⚠️ 主号<10% (可换${data.recommendedAccount || availAccounts[0].id})`;
        } else {
          pillLabel.textContent = `${availAccounts.length} 账号就绪 (主号余 ${agyRem}%)${unauthCount > 0 ? ` · ${unauthCount}待登录` : ''}`;
        }
      }
    }

    // 2. 更新卡片
    accounts.forEach(acc => {
      const box = document.getElementById(`ag-acc-box-${acc.id}`);
      if (!box) return;

      const isUnauth = acc.loggedIn === false;
      const isExhausted = !isUnauth && acc.available === false;

      const nameEl = box.querySelector('.ag-acc-name');
      if (nameEl && acc.name) nameEl.textContent = acc.name;
      const roleEl = box.querySelector('.ag-acc-role');
      if (roleEl && acc.email) roleEl.textContent = acc.email;

      box.classList.remove('ag-box-active', 'ag-box-exhausted', 'ag-box-unauth');
      if (acc.isRunning) {
        box.classList.add('ag-box-active');
      } else if (isUnauth) {
        box.classList.add('ag-box-unauth');
      } else if (isExhausted) {
        box.classList.add('ag-box-exhausted');
      }

      // Badge 状态
      const badge = box.querySelector('.ag-acc-badge');
      if (badge) {
        badge.classList.remove('ag-badge-active', 'ag-badge-exhausted', 'ag-badge-unauth');
        if (acc.isRunning) {
          badge.textContent = '运行中';
          badge.classList.add('ag-badge-active');
        } else if (isUnauth) {
          badge.textContent = '待登录';
          badge.classList.add('ag-badge-unauth');
        } else if (isExhausted) {
          badge.textContent = '已熔断';
          badge.classList.add('ag-badge-exhausted');
        } else {
          badge.textContent = '就绪';
        }
      }

      // 执行状态灯与任务详情
      const dot = box.querySelector('.ag-status-indicator');
      if (dot) {
        if (acc.isRunning) {
          dot.classList.add('ag-running');
        } else {
          dot.classList.remove('ag-running');
        }
      }

      const taskDesc = box.querySelector('.ag-acc-task-desc');
      if (taskDesc) {
        taskDesc.textContent = acc.isRunning ? (acc.task || '执行任务中') : acc.task;
        taskDesc.title = acc.task || '';
      }

      // 5 小时权威限额 (纯粹重置倒计时)
      const q5 = acc.quota?.fiveHour || { remainingPercent: 100, resetTime: '正常', resetRaw: '' };
      const q5Val = box.querySelector('.ag-q5-val');
      const q5Fill = box.querySelector('.ag-q5-fill') || box.querySelectorAll('.ag-quota-fill')[0];
      const q5Sub = box.querySelector('.ag-q5-sub');
      const q5Rem = Math.min(100, Math.max(0, Number(q5.remainingPercent) || 0));
      if (q5Val) {
        q5Val.textContent = `余 ${q5Rem}%`;
      }
      if (q5Fill) {
        q5Fill.style.width = `${q5Rem}%`;
        q5Fill.className = `ag-quota-fill ag-q5-fill ${q5Rem <= 15 ? 'ag-fill-danger' : q5Rem <= 35 ? 'ag-fill-warning' : ''}`.trim();
      }
      if (q5Sub) {
        q5Sub.textContent = `⏱ ${formatCountdown(q5.resetRaw || q5.resetTime)}`;
      }

      // 周汇总权威限额 (纯粹重置倒计时)
      const qW = acc.quota?.weekly || { remainingPercent: 100, resetTime: '正常', resetRaw: '' };
      const qWVal = box.querySelector('.ag-qw-val');
      const qWFill = box.querySelector('.ag-qw-fill') || box.querySelectorAll('.ag-quota-fill')[1];
      const qWSub = box.querySelector('.ag-qw-sub');
      const qWRem = Math.min(100, Math.max(0, Number(qW.remainingPercent) || 0));
      if (qWVal) {
        qWVal.textContent = `余 ${qWRem}%`;
      }
      if (qWFill) {
        qWFill.style.width = `${qWRem}%`;
        qWFill.className = `ag-quota-fill ag-qw-fill ${qWRem <= 15 ? 'ag-fill-danger' : qWRem <= 35 ? 'ag-fill-warning' : ''}`.trim();
      }
      if (qWSub) {
        qWSub.textContent = `⏱ ${formatCountdown(qW.resetRaw || qW.resetTime)}`;
      }

      // 账号总消耗与当日消耗数据小格 (包含缓存读取)
      const statTotalVal = box.querySelector('.ag-stat-total-val');
      const statTotalCell = box.querySelector('.ag-stat-total-cell');
      if (statTotalVal) {
        const totalText = acc.quota?.total?.tokensText || '0';
        statTotalVal.textContent = totalText;
        if (statTotalCell) {
          const net = acc.quota?.total?.netTokensText || '0';
          const cache = acc.quota?.total?.cacheTokensText || '0';
          statTotalCell.title = `总消耗 (含缓存): ${totalText}\n· 纯输入输出: ${net}\n· 上下文缓存: ${cache}`;
        }
      }

      const statTodayVal = box.querySelector('.ag-stat-today-val');
      const statTodayCell = box.querySelector('.ag-stat-today-cell');
      if (statTodayVal) {
        const todayText = acc.quota?.today?.tokensText || acc.quota?.weekly?.todayTokensText || '0';
        statTodayVal.textContent = todayText;
        if (statTodayCell) {
          const net = acc.quota?.today?.netTokensText || '0';
          const cache = acc.quota?.today?.cacheTokensText || '0';
          statTodayCell.title = `当日消耗 (含缓存): ${todayText}\n· 纯输入输出: ${net}\n· 上下文缓存: ${cache}`;
        }
      }

      // 模型下拉框：严格只保留 Google 官方模型
      const select = box.querySelector('.ag-model-select');
      if (select && models.length > 0) {
        const curKeys = Array.from(select.options).map(o => o.value).join('|');
        const targetKeys = models.map(m => m.id).join('|');
        if (curKeys !== targetKeys) {
          select.innerHTML = '';
          models.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.label;
            select.appendChild(opt);
          });
        }
        if (acc.model && select.value !== acc.model) {
          select.value = acc.model;
        }
      }
    });

    const lastSyncEl = document.getElementById('ag-last-sync-time');
    if (lastSyncEl) {
      if (data?.autoRefreshInfo?.lastRefreshTime) {
        const refD = new Date(data.autoRefreshInfo.lastRefreshTime);
        const refHH = String(refD.getHours()).padStart(2, '0');
        const refMM = String(refD.getMinutes()).padStart(2, '0');
        lastSyncEl.textContent = `配额每小时无感更新 (上次更新: ${refHH}:${refMM})`;
      } else {
        const d = new Date();
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        const ss = String(d.getSeconds()).padStart(2, '0');
        lastSyncEl.textContent = `同步时间: ${hh}:${mm}:${ss}`;
      }
    }
  }

  function ensureTopAccountsMonitor() {
    const toolbar = document.querySelector('[data-testid="pane-titlebar-toolbar"]') ||
      document.querySelector('.\\@container\\/titlebar > div:last-child') ||
      document.querySelector('[data-testid="titlebar-more-actions"]')?.closest('[data-testid="pane-titlebar-toolbar"], div') ||
      document.querySelector('.titlebar-container') ||
      document.querySelector('header > div:last-child');
    if (!toolbar) return;

    let wrapper = document.getElementById('ag-top-accounts-wrapper');
    if (wrapper) {
      if (wrapper.parentElement !== toolbar) {
        toolbar.insertBefore(wrapper, toolbar.firstChild);
      }
      return;
    }

    wrapper = document.createElement('div');
    wrapper.id = 'ag-top-accounts-wrapper';
    wrapper.setAttribute('data-v', 'v14');

    // 默认胶囊
    wrapper.innerHTML = `
      <div id="ag-top-accounts-pill" title="悬浮查看 Antigravity 多账号实时状态、Gemini 4 模型配额与切换">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #eab308; flex-shrink: 0;"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
        <div class="ag-pill-dots"></div>
        <span class="ag-pill-text" id="ag-pill-label">加载账号中...</span>
      </div>

      <div id="ag-top-accounts-card">
        <div class="ag-card-header">
          <div class="ag-card-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
            <span>Antigravity 多客户端独立运行与 Gemini 4 配额中心</span>
          </div>
          <div class="ag-card-actions">
            <button id="ag-manual-refresh-btn" class="ag-manual-refresh-btn" type="button" title="点击立即向 Google 权威拉取最新限额与本地用量">
              <svg class="ag-refresh-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
              </svg>
              <span class="ag-refresh-btn-text">刷新配额</span>
            </button>
            <div class="ag-card-status-tag" id="ag-card-status-tag">权威 Quota · 每小时自动同步</div>
          </div>
        </div>

        <div class="ag-accounts-grid" id="ag-accounts-grid"></div>

        <div class="ag-card-footer">
          <div class="ag-footer-tag">
            <span>多客户端独立运行: 各自窗口独立会话 · 项目文件、规则与配置实时共享</span>
          </div>
          <div class="ag-footer-tag">
            <span id="ag-last-sync-time">即时同步</span>
          </div>
        </div>
      </div>
    `;

    // 绑定 Hover 与 Click 事件 (双向状态机控制，彻底消除闪烁)
    const pill = wrapper.querySelector('#ag-top-accounts-pill');
    const card = wrapper.querySelector('#ag-top-accounts-card');

    pill.addEventListener('mouseenter', () => {
      isPillHovered = true;
      syncCardVisibility(false);
    });
    pill.addEventListener('mouseleave', () => {
      isPillHovered = false;
      syncCardVisibility(false);
    });
    card.addEventListener('mouseenter', () => {
      isCardHovered = true;
      syncCardVisibility(false);
    });
    card.addEventListener('mouseleave', () => {
      isCardHovered = false;
      syncCardVisibility(false);
    });

    // 支持点击直接切换卡片显隐
    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = card.classList.contains('ag-visible');
      if (isVisible) {
        isCardPinnedByClick = false;
        isPillHovered = false;
        isCardHovered = false;
        syncCardVisibility(true);
      } else {
        isCardPinnedByClick = true;
        syncCardVisibility(true);
      }
    });

    // 点击外部自动收起
    const onGlobalClick = (e) => {
      if (!card.contains(e.target) && !pill.contains(e.target)) {
        isCardPinnedByClick = false;
        isPillHovered = false;
        isCardHovered = false;
        syncCardVisibility(true);
      }
    };
    document.addEventListener('click', onGlobalClick);

    // 绑定手动刷新配额按钮事件 (按需触发，0 自动轮询，杜绝风控与性能浪费)
    const refreshBtn = card.querySelector('#ag-manual-refresh-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (refreshBtn.classList.contains('ag-refreshing')) return;

        const btnText = refreshBtn.querySelector('.ag-refresh-btn-text');
        refreshBtn.classList.add('ag-refreshing');
        if (btnText) btnText.textContent = '正在刷新...';

        try {
          const res = await fetch('http://127.0.0.1:39200/api/refresh-quota', {
            method: 'POST',
            headers: { 'Accept': 'application/json' }
          });
          const result = await res.json();
          if (res.ok && result?.data) {
            renderAccountsData(result.data);
            if (btnText) btnText.textContent = '✓ 已更新';
            setTimeout(() => {
              if (btnText) btnText.textContent = '刷新配额';
              refreshBtn.classList.remove('ag-refreshing');
            }, 1500);
          } else {
            throw new Error('Refresh failed');
          }
        } catch (err) {
          if (btnText) btnText.textContent = '✗ 刷新超时';
          setTimeout(() => {
            if (btnText) btnText.textContent = '刷新配额';
            refreshBtn.classList.remove('ag-refreshing');
          }, 1500);
        }
      });
    }

    toolbar.insertBefore(wrapper, toolbar.firstChild);

    // 将 card 挂载到 body 根节点，彻底摆脱 titlebar 的 overflow:hidden 限制
    if (card && card.parentElement !== document.body) {
      document.body.appendChild(card);
    }

    // 首次注入时读取一次现有缓存
    fetchAccountStatus(true);
  }

  // ==========================================================================
  // 4. 统一观察器调度 (250ms 节流防抖，彻底消除大模型打字时的无效高频重排)
  // ==========================================================================
  let rafId = 0;
  let lastScheduleTime = 0;
  let scheduleTimer = null;
  const THROTTLE_INTERVAL_MS = 250;

  function runAllEnhancements() {
    if (isStaleInstance()) return;
    rafId = 0;
    lastScheduleTime = performance.now();
    try {
      syncBottomMetrics();
      enhanceTurnFootprints();
      enhanceCodeBlocks();
      ensureExportButton();
      ensureTopAccountsMonitor();
    } catch {}
  }

  function scheduleAllEnhancements() {
    if (isStaleInstance()) {
      try { observer.disconnect(); } catch {}
      return;
    }
    if (document.hidden) return;
    const now = performance.now();
    if (now - lastScheduleTime < THROTTLE_INTERVAL_MS) {
      if (!scheduleTimer) {
        scheduleTimer = setTimeout(() => {
          scheduleTimer = null;
          runAllEnhancements();
        }, THROTTLE_INTERVAL_MS - (now - lastScheduleTime));
      }
      return;
    }
    if (rafId) return;
    rafId = requestAnimationFrame(runAllEnhancements);
  }

  runAllEnhancements();

  const observer = new MutationObserver(() => {
    scheduleAllEnhancements();
  });

  if (document.body) {
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      if (document.body) {
        observer.observe(document.body, {
          childList: true,
          subtree: true
        });
      }
      runAllEnhancements();
    });
  }

  // 启动全局低频后台静默数据同步定时器 (每 30 秒向本地内存服务同步一次，内存/CPU 几乎为 0)
  if (!accountsPollTimer) {
    accountsPollTimer = setInterval(() => {
      if (isStaleInstance()) {
        clearInterval(accountsPollTimer);
        accountsPollTimer = null;
        return;
      }
      if (!document.hidden) {
        fetchAccountStatus(false);
      }
    }, 30000);
  }

  // 挂载守护自愈定时器（每 2 秒自检一次顶栏与底栏节点，应对 React 异步加载、跨窗口切换或热重载导致的节点冲刷）
  const guardianTimer = setInterval(() => {
    if (isStaleInstance()) {
      clearInterval(guardianTimer);
      return;
    }
    if (document.hidden) return;
    const hasTop = !!document.getElementById('ag-top-accounts-wrapper');
    const hasBottom = !!document.getElementById('ag-live-metrics-pill');
    if (!hasTop || !hasBottom) {
      runAllEnhancements();
    }
  }, 2000);

  const onVisibilityOrFocus = () => {
    if (isStaleInstance()) return;
    if (!document.hidden) {
      runAllEnhancements();
      fetchAccountStatus(false);
    }
  };
  document.addEventListener('visibilitychange', onVisibilityOrFocus);
  window.addEventListener('focus', onVisibilityOrFocus);

  if (typeof ctx.onCleanup === 'function') {
    ctx.onCleanup(() => {
      if (window.__ag_active_custom_instance === CURRENT_INSTANCE_ID) {
        window.__ag_active_custom_instance = null;
      }
      if (window.__ag_on_tooltip_rendered === bindTooltipPeriodClicks) {
        window.__ag_on_tooltip_rendered = null;
      }
      try {
        observer.disconnect();
      } catch {}
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      if (guardianTimer) {
        clearInterval(guardianTimer);
      }
      if (rafId) {
        try {
          cancelAnimationFrame(rafId);
        } catch {}
        rafId = 0;
      }
      if (scheduleTimer) {
        clearTimeout(scheduleTimer);
        scheduleTimer = null;
      }
      if (accountsPollTimer) {
        clearInterval(accountsPollTimer);
        accountsPollTimer = null;
      }
      if (visibilityTimer) {
        clearTimeout(visibilityTimer);
        visibilityTimer = null;
      }
      isPillHovered = false;
      isCardHovered = false;
      isCardPinnedByClick = false;
      const topAccountsWrap = document.getElementById('ag-top-accounts-wrapper');
      if (topAccountsWrap) topAccountsWrap.remove();
      document.querySelectorAll('#ag-top-accounts-card').forEach((n) => n.remove());
      const legacyTrack = document.getElementById('ag-ctx-progress-track');
      if (legacyTrack) legacyTrack.remove();
      const legacyRing = document.getElementById('ag-ctx-progress-ring');
      if (legacyRing) legacyRing.remove();
      const topHud = document.getElementById('ag-top-hud-pill');
      if (topHud) topHud.remove();
      const badge = document.getElementById('ag-metrics-mode-badge');
      if (badge) badge.remove();
      const expBtn = document.getElementById('ag-export-md-btn');
      if (expBtn) expBtn.remove();
      document.querySelectorAll('.ag-turn-footprint').forEach((n) => n.remove());
      document.querySelectorAll('.ag-code-collapse-bar, .ag-code-toggle-mini, .ag-pre-sticky-copy').forEach((n) => n.remove());
      document.querySelectorAll('.ag-code-collapsed').forEach((n) => {
        n.classList.remove('ag-code-collapsed');
        n.removeAttribute('data-ag-collapsed');
        n.removeAttribute('data-ag-user-toggled');
      });
      document.querySelectorAll('.ag-sticky-code-header').forEach((n) => n.classList.remove('ag-sticky-code-header'));
      document.querySelectorAll('.ag-code-card-sticky-wrap').forEach((n) => {
        n.classList.remove('ag-code-card-sticky-wrap');
        if (n.style.overflow === 'visible') n.style.removeProperty('overflow');
      });
    });
  }
})(ctx);
