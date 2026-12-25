((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { ENABLE_EXPORT_MARKDOWN } = API;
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


  function buildMetaHeader(modeLabel) {
    const title = (document.title || 'Antigravity 对话').replace(/\s+-\s+Antigravity.*$/, '').trim();
    const model = document.querySelector('[data-testid="model-selector-trigger"]')?.textContent?.trim() || 'Unknown';
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const ts = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    return `> **标题**：${title}  \n> **模型**：${model}  \n> **范围**：${modeLabel}  \n> **导出时间**：${ts}\n\n---\n\n`;
  }

  function extractAiOnlyMarkdown() {
    const agents = Array.from(document.querySelectorAll('[data-testid="agent-response"]'));
    const parts = [];
    agents.forEach((el, idx) => {
      const clone = el.cloneNode(true);
      clone.querySelectorAll('.ag-turn-footprint, .ag-sticky-code-header, .ag-code-expand-footer').forEach((n) => n.remove());
      const md = blockNodeToMarkdown(clone).trim();
      if (md) parts.push(`### 回复 ${idx + 1}\n\n${md}`);
    });
    return parts.join('\n\n---\n\n');
  }

  function extractCodeOnlyMarkdown() {
    const blocks = Array.from(document.querySelectorAll('[data-testid="agent-response"] pre, [data-markdown-root] pre'));
    const seen = new Set();
    const parts = [];
    let idx = 0;
    blocks.forEach((pre) => {
      if (seen.has(pre)) return;
      seen.add(pre);
      const code = pre.querySelector('code') || pre;
      const cls = (code.className || pre.className || '') + ' ' + (pre.closest('[data-language]')?.getAttribute('data-language') || '');
      const lm = cls.match(/(?:language-|lang-)([\w#+.-]+)/i);
      const lang = lm ? lm[1] : '';
      const text = (code.textContent || '').replace(/\n$/, '');
      if (!text.trim()) return;
      idx++;
      parts.push(`#### 代码段 ${idx}${lang ? ` (${lang})` : ''}\n\n\`\`\`${lang}\n${text}\n\`\`\``);
    });
    return parts.join('\n\n');
  }

  function getSafeTitle() {
    return (document.title || 'conversation')
      .replace(/\s+-\s+Antigravity.*$/, '')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim() || 'conversation';
  }

  async function runExport(scope, download, withMeta) {
    let body = '';
    let label = '全文';
    if (scope === 'ai') {
      body = extractAiOnlyMarkdown();
      label = '仅 AI 回复';
    } else if (scope === 'code') {
      body = extractCodeOnlyMarkdown();
      label = '仅代码块';
    } else {
      body = extractConversationMarkdown();
      label = '全文';
    }
    const content = (withMeta ? buildMetaHeader(label) : '') + (body || '（当前范围无内容）');
    const btn = document.getElementById('ag-export-md-btn');
    const lbl = btn ? btn.querySelector('.ag-export-label') : null;
    if (download) {
      const suffix = scope === 'all' ? '' : `-${scope}`;
      downloadMarkdownFile(`${getSafeTitle()}${suffix}.md`, content);
      if (btn) btn.setAttribute('data-state', 'ok');
      if (lbl) lbl.textContent = '已下载 ✓';
    } else {
      await copyToClipboard(content);
      if (btn) btn.setAttribute('data-state', 'ok');
      if (lbl) lbl.textContent = '已复制 ✓';
    }
    setTimeout(() => {
      if (btn && btn.isConnected) {
        btn.removeAttribute('data-state');
        if (lbl) lbl.textContent = '导出 MD';
      }
    }, 1800);
  }

  let closeExportMenuFn = null;

  function ensureExportMenu(wrap) {
    let menu = document.getElementById('ag-export-menu');
    if (menu) return menu;
    menu = document.createElement('div');
    menu.id = 'ag-export-menu';
    const metaDefault = (() => {
      try { return localStorage.getItem('ag_export_meta') !== '0'; } catch { return true; }
    })();
    menu.innerHTML = [
      `<div class="ag-pop-title">导出纯净 Markdown</div>`,
      `<button type="button" class="ag-pop-item" data-scope="all" data-dl="0"><span>📋 复制全文</span></button>`,
      `<button type="button" class="ag-pop-item" data-scope="all" data-dl="1"><span>💾 下载全文 .md</span></button>`,
      `<button type="button" class="ag-pop-item" data-scope="ai" data-dl="0"><span>🤖 仅复制 AI 回复</span></button>`,
      `<button type="button" class="ag-pop-item" data-scope="code" data-dl="0"><span>💻 仅汇总代码块</span></button>`,
      `<div class="ag-pop-sep"></div>`,
      `<label class="ag-pop-check"><input type="checkbox" id="ag-export-with-meta" ${metaDefault ? 'checked' : ''}/> 附带标题 / 模型 / 时间</label>`
    ].join('');
    document.body.appendChild(menu);

    const chk = menu.querySelector('#ag-export-with-meta');
    if (chk) {
      chk.addEventListener('change', () => {
        try { localStorage.setItem('ag_export_meta', chk.checked ? '1' : '0'); } catch {}
      });
    }
    menu.querySelectorAll('.ag-pop-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const scope = item.getAttribute('data-scope') || 'all';
        const dl = item.getAttribute('data-dl') === '1';
        const withMeta = chk ? chk.checked : true;
        menu.classList.remove('ag-open');
        runExport(scope, dl, withMeta);
      });
    });

    closeExportMenuFn = (e) => {
      if (!menu.classList.contains('ag-open')) return;
      if (e && (menu.contains(e.target) || (wrap && wrap.contains(e.target)))) return;
      menu.classList.remove('ag-open');
    };
    document.addEventListener('click', closeExportMenuFn);
    return menu;
  }

  function ensureExportButton() {
    let wrap = document.getElementById('ag-export-md-wrap');
    if (!ENABLE_EXPORT_MARKDOWN) {
      if (wrap) wrap.remove();
      const oldMenu = document.getElementById('ag-export-menu');
      if (oldMenu) oldMenu.remove();
      return;
    }
    const isChatPage = window.location.pathname.startsWith('/c/');
    if (!isChatPage) {
      if (wrap) wrap.style.display = 'none';
      const m = document.getElementById('ag-export-menu');
      if (m) m.classList.remove('ag-open');
      return;
    }
    const moreBtn = document.querySelector('[data-testid="titlebar-more-actions"]');
    if (!moreBtn || !moreBtn.parentElement) return;

    // 清理旧版独立按钮
    const legacy = document.getElementById('ag-export-md-btn');
    if (legacy && (!wrap || !wrap.contains(legacy))) legacy.remove();

    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'ag-export-md-wrap';
      wrap.innerHTML =
        '<button id="ag-export-md-btn" type="button" title="点击：复制全文 Markdown\nShift+点击：下载 .md">' +
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>' +
        '<span class="ag-export-label">导出 MD</span></button>' +
        '<button id="ag-export-md-caret" type="button" title="选择导出范围（全文 / AI / 代码块）" aria-label="更多导出选项">▾</button>';
      moreBtn.parentElement.insertBefore(wrap, moreBtn);

      const mainBtn = wrap.querySelector('#ag-export-md-btn');
      const caretBtn = wrap.querySelector('#ag-export-md-caret');
      mainBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const withMeta = (() => { try { return localStorage.getItem('ag_export_meta') !== '0'; } catch { return true; } })();
        runExport('all', e.shiftKey, withMeta);
      });
      caretBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const menu = ensureExportMenu(wrap);
        const r = wrap.getBoundingClientRect();
        menu.style.top = `${Math.round(r.bottom + 6)}px`;
        menu.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
        menu.classList.toggle('ag-open');
      });
    } else if (wrap.style.display === 'none') {
      wrap.style.display = 'inline-flex';
    }
  }

  API.copyToClipboard = copyToClipboard;
  API.ensureExportButton = ensureExportButton;
  ctx.onCleanup(() => {
    if (closeExportMenuFn) document.removeEventListener('click', closeExportMenuFn);
    const m = document.getElementById('ag-export-menu');
    if (m) m.remove();
    const w = document.getElementById('ag-export-md-wrap');
    if (w) w.remove();
  });
})(window.__AG_PATCH_CTX__);
