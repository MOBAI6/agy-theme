/**
 * user/custom.js — 用户层增强模块共享入口与配置中心
 * 模块按文件名顺序自动由 core/daemon.mjs 拼接加载自 user/modules/*.js。
 * 私有扩展（不纳入 Git 版本控制）可放在 user/custom.local.js / user/custom.local.css。
 */
((ctx) => {
  if (!ctx || window.top !== window) return;

  const CURRENT_INSTANCE_ID = Date.now() + '_' + Math.random();
  window.__ag_active_custom_instance = CURRENT_INSTANCE_ID;

  function isStaleInstance() {
    return window.__ag_active_custom_instance !== CURRENT_INSTANCE_ID;
  }

  const CUSTOM_CFG =
    ctx.config && ctx.config.customFeatures && typeof ctx.config.customFeatures === 'object'
      ? ctx.config.customFeatures
      : {};

  function formatTokens(n) {
    if (!n || n <= 0) return '0';
    if (n >= 1000000000) return (n / 1000000000).toFixed(2) + 'B';
    if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
    if (n >= 10000) return Math.round(n / 1000) + 'k';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (ch) => {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }

  // 与 daemon.mjs 默认口径统一为 256000
  const DEFAULT_CONTEXT_LIMIT = Number(ctx.config && ctx.config.contextLimit) > 0 ? Number(ctx.config.contextLimit) : 256000;

  window.__AG_MOD_API__ = {
    ctx,
    instanceId: CURRENT_INSTANCE_ID,
    isStaleInstance,
    CUSTOM_CFG,
    DEFAULT_CONTEXT_LIMIT,
    ENABLE_TURN_FOOTPRINTS: CUSTOM_CFG.turnFootprints !== false,
    ENABLE_CODE_COLLAPSE: CUSTOM_CFG.codeCollapse !== false,
    ENABLE_EXPORT_MARKDOWN: CUSTOM_CFG.exportMarkdown !== false,
    ENABLE_RING_QUICK_ACTIONS: CUSTOM_CFG.ringQuickActions !== false,
    ENABLE_OUTLINE_NAV: CUSTOM_CFG.outlineNav !== false,
    ENABLE_SETTINGS_DRAWER: CUSTOM_CFG.settingsDrawer !== false,
    ENABLE_PROFILE_BADGE: CUSTOM_CFG.profileBadge !== false,
    // 开源仓库默认关闭，避免未启动 127.0.0.1:39200 私有监控服务的用户持续轮询报错
    ENABLE_ACCOUNTS_MONITOR: CUSTOM_CFG.accountsMonitor === true,
    COLLAPSE_LINE_THRESHOLD: Number(CUSTOM_CFG.codeCollapseLines) > 0 ? Number(CUSTOM_CFG.codeCollapseLines) : 25,
    COLLAPSE_HEIGHT_THRESHOLD: Number(CUSTOM_CFG.codeCollapseHeight) > 0 ? Number(CUSTOM_CFG.codeCollapseHeight) : 380,
    formatTokens,
    escapeHtml,
    // 模块钩子占位（由各模块填充）
    syncBottomMetrics: () => {},
    enhanceTurnFootprints: () => {},
    enhanceCodeBlocks: () => {},
    ensureExportButton: () => {},
    syncOutlineNav: () => {},
    ensureSettingsButton: () => {},
    openSettingsDrawer: () => {},
    ensureProfileBadge: () => {},
    ensureTopAccountsMonitor: () => {},
    fetchAccountStatus: () => {},
    copyToClipboard: async (text) => {
      try {
        await navigator.clipboard.writeText(String(text || ''));
        return true;
      } catch {
        return false;
      }
    }
  };
})(window.__AG_PATCH_CTX__);
