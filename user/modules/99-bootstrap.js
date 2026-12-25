/**
 * module: 99-bootstrap.js
 * 统一观察器调度与 250ms 节流防抖（消除大模型流式输出时的无效高频重排）
 */
((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { isStaleInstance } = API;

  let scheduleTimer = null;
  let lastRunTs = 0;
  const THROTTLE_INTERVAL_MS = 250;

  function runAllEnhancements() {
    if (isStaleInstance()) return;
    API.syncBottomMetrics();
    API.enhanceTurnFootprints();
    API.enhanceCodeBlocks();
    API.ensureExportButton();
    API.ensureSettingsButton();
    API.ensureProfileBadge();
    API.syncOutlineNav();
    API.ensureTopAccountsMonitor();
  }

  function scheduleAllEnhancements() {
    if (isStaleInstance()) return;
    const now = Date.now();
    const elapsed = now - lastRunTs;
    if (elapsed >= THROTTLE_INTERVAL_MS) {
      lastRunTs = now;
      runAllEnhancements();
    } else if (!scheduleTimer) {
      scheduleTimer = setTimeout(() => {
        scheduleTimer = null;
        if (isStaleInstance()) return;
        lastRunTs = Date.now();
        runAllEnhancements();
      }, THROTTLE_INTERVAL_MS - elapsed);
    }
  }

  runAllEnhancements();

  const observer = new MutationObserver(() => {
    scheduleAllEnhancements();
  });

  const onDomReady = () => {
    if (isStaleInstance()) return;
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
    runAllEnhancements();
  };

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  } else {
    document.addEventListener('DOMContentLoaded', onDomReady, { once: true });
  }

  // 守护自愈定时器：仅检查已启用模块的节点，避免 accountsMonitor 关闭时无意义自愈
  const guardianTimer = setInterval(() => {
    if (isStaleInstance()) {
      clearInterval(guardianTimer);
      return;
    }
    if (document.hidden) return;
    const needTop = API.ENABLE_ACCOUNTS_MONITOR && !document.getElementById('ag-top-accounts-wrapper');
    const needBottom = !document.getElementById('ag-live-metrics-pill');
    const needProfile = API.ENABLE_PROFILE_BADGE && !document.getElementById('ag-profile-badge');
    const needSettings = API.ENABLE_SETTINGS_DRAWER && !document.getElementById('ag-settings-drawer-btn');
    if (needTop || needBottom || needProfile || needSettings) {
      runAllEnhancements();
    }
  }, 2000);

  const onVisibilityOrFocus = () => {
    if (isStaleInstance()) return;
    if (!document.hidden) {
      runAllEnhancements();
      if (API.ENABLE_ACCOUNTS_MONITOR) API.fetchAccountStatus(false);
    }
  };
  document.addEventListener('visibilitychange', onVisibilityOrFocus);
  window.addEventListener('focus', onVisibilityOrFocus);

  const onResize = () => {
    if (isStaleInstance()) return;
    API.syncOutlineNav();
  };
  window.addEventListener('resize', onResize, { passive: true });

  ctx.onCleanup(() => {
    observer.disconnect();
    if (scheduleTimer) {
      clearTimeout(scheduleTimer);
      scheduleTimer = null;
    }
    clearInterval(guardianTimer);
    document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    window.removeEventListener('focus', onVisibilityOrFocus);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('DOMContentLoaded', onDomReady);
  });
})(window.__AG_PATCH_CTX__);
