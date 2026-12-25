/**
 * module: 05-outline-nav.js
 * 长对话提问目录 / 右侧极简圆点刻度导航
 * 悬停预览该轮用户提问摘要，点击平滑滚动定位；仅在聊天页且已挂载 >= 2 轮提问时显示。
 */
((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { ENABLE_OUTLINE_NAV, escapeHtml } = API;

  let lastSig = '';
  let boundScroller = null;
  let scrollRaf = null;

  function findChatScroller(sampleEl) {
    let p = sampleEl ? sampleEl.parentElement : null;
    while (p && p !== document.body) {
      const ov = getComputedStyle(p).overflowY;
      if ((ov === 'auto' || ov === 'scroll') && p.clientHeight > 120) {
        return p;
      }
      p = p.parentElement;
    }
    return null;
  }

  function updateActiveDot(nav, userEls, scroller) {
    if (!nav || !scroller || userEls.length === 0) return;
    const midY = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.35;
    let activeIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < userEls.length; i++) {
      const d = Math.abs(userEls[i].getBoundingClientRect().top - midY);
      if (d < bestDist) {
        bestDist = d;
        activeIdx = i;
      }
    }
    nav.querySelectorAll('.ag-outline-dot').forEach((dot, idx) => {
      dot.classList.toggle('ag-active', idx === activeIdx);
    });
  }

  function syncOutlineNav() {
    let nav = document.getElementById('ag-outline-nav');
    if (!ENABLE_OUTLINE_NAV || !window.location.pathname.startsWith('/c/')) {
      if (nav) nav.remove();
      lastSig = '';
      return;
    }

    const userEls = Array.from(document.querySelectorAll('[data-testid="user-message-content"]'));
    if (userEls.length < 2) {
      if (nav) nav.style.display = 'none';
      return;
    }

    const scroller = findChatScroller(userEls[0]);
    if (!scroller) return;

    if (!nav) {
      nav = document.createElement('div');
      nav.id = 'ag-outline-nav';
      nav.setAttribute('aria-label', '提问目录导航');
      document.body.appendChild(nav);
    }
    nav.style.display = 'flex';

    // 跟随聊天滚动容器定位右侧（避开滚动条）
    const sr = scroller.getBoundingClientRect();
    nav.style.top = `${Math.round(sr.top + sr.height / 2)}px`;
    nav.style.right = `${Math.max(10, Math.round(window.innerWidth - sr.right + 12))}px`;

    const snippets = userEls.map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 36));
    const sig = window.location.pathname + '|' + snippets.join('\u0001');
    if (sig !== lastSig) {
      lastSig = sig;
      nav.innerHTML = snippets
        .map(
          (txt, i) =>
            `<button type="button" class="ag-outline-dot" data-idx="${i}" aria-label="跳转到第 ${i + 1} 轮提问">` +
            `<span class="ag-outline-tick"></span>` +
            `<span class="ag-outline-tip"><span class="ag-outline-num">#${i + 1}</span>${escapeHtml(txt || '（空消息）')}</span>` +
            `</button>`
        )
        .join('');

      nav.querySelectorAll('.ag-outline-dot').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = Number(btn.getAttribute('data-idx'));
          const curEls = document.querySelectorAll('[data-testid="user-message-content"]');
          const target = curEls[idx];
          if (target && target.isConnected) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target.classList.remove('ag-outline-flash');
            void target.offsetWidth;
            target.classList.add('ag-outline-flash');
            setTimeout(() => target.classList.remove('ag-outline-flash'), 1100);
          }
        });
      });
    }

    if (boundScroller !== scroller) {
      if (boundScroller && boundScroller.__ag_outline_onscroll) {
        boundScroller.removeEventListener('scroll', boundScroller.__ag_outline_onscroll);
      }
      const onScroll = () => {
        if (scrollRaf) return;
        scrollRaf = requestAnimationFrame(() => {
          scrollRaf = null;
          const curNav = document.getElementById('ag-outline-nav');
          const curEls = Array.from(document.querySelectorAll('[data-testid="user-message-content"]'));
          updateActiveDot(curNav, curEls, scroller);
        });
      };
      scroller.__ag_outline_onscroll = onScroll;
      scroller.addEventListener('scroll', onScroll, { passive: true });
      boundScroller = scroller;
    }

    updateActiveDot(nav, userEls, scroller);
  }

  API.syncOutlineNav = syncOutlineNav;
  ctx.onCleanup(() => {
    if (boundScroller && boundScroller.__ag_outline_onscroll) {
      boundScroller.removeEventListener('scroll', boundScroller.__ag_outline_onscroll);
      delete boundScroller.__ag_outline_onscroll;
    }
    boundScroller = null;
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    const nav = document.getElementById('ag-outline-nav');
    if (nav) nav.remove();
  });
})(window.__AG_PATCH_CTX__);
