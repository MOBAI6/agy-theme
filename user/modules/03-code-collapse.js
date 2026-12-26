((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { ENABLE_CODE_COLLAPSE, COLLAPSE_LINE_THRESHOLD, COLLAPSE_HEIGHT_THRESHOLD } = API;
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
            await API.copyToClipboard(text);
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

  API.enhanceCodeBlocks = enhanceCodeBlocks;
})(window.__AG_PATCH_CTX__);
