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

    let track = document.getElementById('ag-ctx-progress-track');
    if (!track) {
      track = document.createElement('div');
      track.id = 'ag-ctx-progress-track';
      track.innerHTML = '<div id="ag-ctx-progress-fill"></div>';
      pill.appendChild(track);
    }

    const fill = track.querySelector('#ag-ctx-progress-fill');
    if (!fill) return;

    const widthPct = Math.min(100, Math.max(0, pct || 0));
    const level = widthPct >= 90 ? 'crit' : widthPct >= 75 ? 'warn' : widthPct >= 55 ? 'mid' : 'ok';

    track.style.display = 'block';
    fill.style.width = `${widthPct}%`;
    if (fill.getAttribute('data-level') !== level) {
      fill.setAttribute('data-level', level);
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

  // 挂载守护自愈定时器（每 2 秒自检一次顶栏与底栏节点，应对 React 异步加载、跨窗口切换或热重载导致的节点冲刷）
  const guardianTimer = setInterval(() => {
    if (isStaleInstance()) {
      clearInterval(guardianTimer);
      return;
    }
    if (document.hidden) return;
    const hasBottom = !!document.getElementById('ag-live-metrics-pill');
    if (!hasBottom) {
      runAllEnhancements();
    }
  }, 2000);

  const onVisibilityOrFocus = () => {
    if (isStaleInstance()) return;
    if (!document.hidden) {
      runAllEnhancements();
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
      const track = document.getElementById('ag-ctx-progress-track');
      if (track) track.remove();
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
