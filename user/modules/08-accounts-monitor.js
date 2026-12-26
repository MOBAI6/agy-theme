((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { ENABLE_ACCOUNTS_MONITOR, formatTokens, isStaleInstance } = API;
  if (!ENABLE_ACCOUNTS_MONITOR) {
    // 默认关闭：彻底零轮询、零定时器、不请求本地 39200 私有监控服务
    API.ensureTopAccountsMonitor = () => {
      const w = document.getElementById('ag-top-accounts-wrapper');
      if (w) w.remove();
      document.querySelectorAll('#ag-top-accounts-card').forEach((n) => n.remove());
    };
    API.fetchAccountStatus = () => {};
    return;
  }
  let isPillHovered = false;
  let isCardHovered = false;
  let isCardPinnedByClick = false;
  let visibilityTimer = null;
  let accountsPollTimer = null;
  let lastAccountsDataSig = '';
  let onGlobalClickHandler = null;

  function formatAccountName(acc) {
    return acc.shortName || acc.id;
  }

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

  // 邮箱可见性状态 (默认隐藏，仅临时显示；不持久化)
  let emailsVisible = false;

  function maskEmail(email) {
    if (!email) return '';
    const at = email.indexOf('@');
    if (at <= 0) return '•••••';
    const local = email.slice(0, at);
    const domain = email.slice(at);
    const head = local.slice(0, Math.min(3, local.length));
    return `${head}${'•'.repeat(Math.max(4, Math.min(8, local.length - head.length)))}${domain}`;
  }

  function displayEmail(acc) {
    const email = acc.email || `待登录 (${acc.id})`;
    return emailsVisible ? email : maskEmail(email);
  }

  function applyEmailVisibility() {
    document.querySelectorAll('#ag-accounts-grid .ag-acc-role').forEach((el) => {
      const raw = el.getAttribute('data-raw-email') || el.textContent;
      el.setAttribute('data-raw-email', raw);
      el.textContent = emailsVisible ? raw : maskEmail(raw);
    });
    const toggleBtn = document.getElementById('ag-email-toggle-btn');
    if (toggleBtn) {
      toggleBtn.textContent = emailsVisible ? '🙈 隐藏邮箱' : '👁 显示邮箱';
      toggleBtn.classList.toggle('ag-email-on', emailsVisible);
    }
  }

  function buildAccountBoxHtml(acc) {
    const emailText = displayEmail(acc);
    return `
      <div class="ag-account-box" id="ag-acc-box-${acc.id}">
        <div class="ag-acc-head">
          <div class="ag-acc-name-wrap">
            <span class="ag-acc-name">${formatAccountName(acc)}</span>
            <span class="ag-acc-role" data-raw-email="${acc.email || `待登录 (${acc.id})`}">${emailText}</span>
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
      .map(a => `<span class="ag-pill-dot" id="ag-dot-${a.id}" title="${formatAccountName(a)}"></span>`)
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
          pillLabel.textContent = `⚠️ agy<10% (可换${data.recommendedAccount || availAccounts[0].id})`;
        } else {
          pillLabel.textContent = `${availAccounts.length} 账号就绪 (agy余 ${agyRem}%)${unauthCount > 0 ? ` · ${unauthCount}待登录` : ''}`;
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
      if (nameEl) nameEl.textContent = formatAccountName(acc);
      const roleEl = box.querySelector('.ag-acc-role');
      if (roleEl && acc.email) {
        roleEl.setAttribute('data-raw-email', acc.email);
        roleEl.textContent = displayEmail(acc);
      }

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
        lastSyncEl.textContent = `配额手动刷新 (上次刷新: ${refHH}:${refMM})`;
      } else {
        lastSyncEl.textContent = '配额未刷新过 · 点击「刷新配额」拉取';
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
            <button id="ag-email-toggle-btn" class="ag-email-toggle-btn" type="button" title="临时显示/隐藏各账号邮箱 (不记忆，刷新后恢复隐藏)">👁 显示邮箱</button>
            <button id="ag-manual-refresh-btn" class="ag-manual-refresh-btn" type="button" title="点击立即向 Google 权威拉取最新限额与本地用量">
              <svg class="ag-refresh-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
              </svg>
              <span class="ag-refresh-btn-text">刷新配额</span>
            </button>
            <div class="ag-card-status-tag" id="ag-card-status-tag">本地同步 · 手动拉取远端</div>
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
    if (onGlobalClickHandler) {
      document.removeEventListener('click', onGlobalClickHandler);
    }
    onGlobalClickHandler = (e) => {
      if (!card.contains(e.target) && !pill.contains(e.target)) {
        isCardPinnedByClick = false;
        isPillHovered = false;
        isCardHovered = false;
        syncCardVisibility(true);
      }
    };
    document.addEventListener('click', onGlobalClickHandler);

    // 绑定邮箱显隐切换按钮
    const emailBtn = card.querySelector('#ag-email-toggle-btn');
    if (emailBtn && emailBtn.dataset.agBound !== '1') {
      emailBtn.dataset.agBound = '1';
      emailBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        emailsVisible = !emailsVisible;
        applyEmailVisibility();
      });
    }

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

  // 启动全局低频后台静默数据同步定时器 (每 30 秒向本地监控服务同步一次)
  if (!accountsPollTimer) {
    accountsPollTimer = setInterval(() => {
      if (isStaleInstance()) {
        clearInterval(accountsPollTimer);
        accountsPollTimer = null;
        return;
      }
      if (!document.hidden) fetchAccountStatus(false);
    }, 30000);
  }
  API.ensureTopAccountsMonitor = ensureTopAccountsMonitor;
  API.fetchAccountStatus = fetchAccountStatus;
  ctx.onCleanup(() => {
    if (accountsPollTimer) {
      clearInterval(accountsPollTimer);
      accountsPollTimer = null;
    }
    if (visibilityTimer) {
      clearTimeout(visibilityTimer);
      visibilityTimer = null;
    }
    if (onGlobalClickHandler) {
      document.removeEventListener('click', onGlobalClickHandler);
      onGlobalClickHandler = null;
    }
    const w = document.getElementById('ag-top-accounts-wrapper');
    if (w) w.remove();
    document.querySelectorAll('#ag-top-accounts-card').forEach((n) => n.remove());
  });
})(window.__AG_PATCH_CTX__);
