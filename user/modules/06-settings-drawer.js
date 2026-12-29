/**
 * module: 06-settings-drawer.js
 * 主题微调快捷面板（免改 JSON）
 * 通过 core/daemon.mjs 提供的 ctx.saveConfig() 安全白名单写回 user/config.json 并实时热生效。
 */
((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { ENABLE_SETTINGS_DRAWER } = API;

  let outsideHandler = null;
  let configSavedHandler = null;

  function currentVal(obj, key, fallback) {
    return obj && obj[key] !== undefined ? obj[key] : fallback;
  }

  function closeDrawer() {
    const d = document.getElementById('ag-settings-drawer');
    if (d) d.classList.remove('ag-open');
  }

  function ensureDrawer() {
    let drawer = document.getElementById('ag-settings-drawer');
    if (drawer) return drawer;

    // 以 daemon 最新缓存的配置为准（保存后 daemon 会热重建 activeConfig），
    // 避免拿旧 ctx.config 快照渲染下拉框，造成“刚保存的值回显为旧值”的错位。
    const cfg = window.__ag_last_effective_config || ctx.config || {};
    const mods = cfg.modules || {};
    const cf = cfg.customFeatures || {};
    const tv = cfg.themeVars || {};

    const curPreset = cfg.preset || ctx.preset || 'vintage-deep';
    const curCtx = cfg.contextLimit === 'auto' ? 'auto' : String(cfg.contextLimit || 256000);
    const curFont = tv['--ag-chat-font-size'] || '';

    drawer = document.createElement('div');
    drawer.id = 'ag-settings-drawer';
    drawer.innerHTML = [
      '<div class="ag-sd-head">',
      '  <span class="ag-sd-title">🎨 主题微调面板</span>',
      '  <button type="button" class="ag-sd-close" title="关闭">×</button>',
      '</div>',
      '<div class="ag-sd-body">',
      '  <div class="ag-sd-row">',
      '    <label>白天配色预设</label>',
      '    <select id="ag-sd-preset">',
      `      <option value="vintage-deep" ${curPreset === 'vintage-deep' ? 'selected' : ''}>书卷暖纸 (vintage-deep)</option>`,
      `      <option value="high-contrast" ${curPreset === 'high-contrast' ? 'selected' : ''}>高对比度 (high-contrast)</option>`,
      `      <option value="claude-paper" ${curPreset === 'claude-paper' ? 'selected' : ''}>净白纸感 (claude-paper)</option>`,
      '    </select>',
      '  </div>',
      '  <div class="ag-sd-row">',
      '    <label>上下文压缩阈值</label>',
      '    <select id="ag-sd-ctx-limit">',
      `      <option value="auto" ${curCtx === 'auto' ? 'selected' : ''}>自动探测</option>`,
      `      <option value="200000" ${curCtx === '200000' ? 'selected' : ''}>200k</option>`,
      `      <option value="256000" ${curCtx === '256000' ? 'selected' : ''}>256k</option>`,
      `      <option value="512000" ${curCtx === '512000' ? 'selected' : ''}>512k</option>`,
      `      <option value="1000000" ${curCtx === '1000000' ? 'selected' : ''}>1M</option>`,
      '    </select>',
      '  </div>',
      '  <div class="ag-sd-row">',
      '    <label>正文字号变量</label>',
      '    <select id="ag-sd-fontsize">',
      `      <option value="" ${curFont === '' ? 'selected' : ''}>默认</option>`,
      `      <option value="14px" ${curFont === '14px' ? 'selected' : ''}>14px (紧凑)</option>`,
      `      <option value="15px" ${curFont === '15px' ? 'selected' : ''}>15px (标准)</option>`,
      `      <option value="16px" ${curFont === '16px' ? 'selected' : ''}>16px (舒展)</option>`,
      `      <option value="17px" ${curFont === '17px' ? 'selected' : ''}>17px (大字)</option>`,
      '    </select>',
      '  </div>',
      '  <div class="ag-sd-sep"></div>',
      '  <div class="ag-sd-checks">',
      `    <label class="ag-pop-check"><input type="checkbox" data-mod="i18n" ${mods.i18n ? 'checked' : ''}/> 插件汉化（官方中文时建议关闭）</label>`,
      `    <label class="ag-pop-check"><input type="checkbox" data-cf="turnFootprints" ${currentVal(cf, 'turnFootprints', true) ? 'checked' : ''}/> Turn 级微足迹</label>`,
      `    <label class="ag-pop-check"><input type="checkbox" data-cf="codeCollapse" ${currentVal(cf, 'codeCollapse', true) ? 'checked' : ''}/> 长代码块自动折叠</label>`,
      `    <label class="ag-pop-check"><input type="checkbox" data-cf="exportMarkdown" ${currentVal(cf, 'exportMarkdown', true) ? 'checked' : ''}/> 导出纯净 Markdown</label>`,
      `    <label class="ag-pop-check"><input type="checkbox" data-cf="outlineNav" ${currentVal(cf, 'outlineNav', true) ? 'checked' : ''}/> 右侧提问目录导航</label>`,
      `    <label class="ag-pop-check"><input type="checkbox" data-cf="profileBadge" ${currentVal(cf, 'profileBadge', true) ? 'checked' : ''}/> 多账号窗口色标</label>`,
      '  </div>',
      '</div>',
      '<div class="ag-sd-foot">',
      '  <span class="ag-sd-status" id="ag-sd-status">改动写入 user/config.json 并实时热生效</span>',
      '  <button type="button" class="ag-sd-save" id="ag-sd-save-btn">保存并应用</button>',
      '</div>'
    ].join('');
    document.body.appendChild(drawer);

    const statusEl = drawer.querySelector('#ag-sd-status');
    const saveBtn = drawer.querySelector('#ag-sd-save-btn');
    drawer.querySelector('.ag-sd-close').addEventListener('click', closeDrawer);

    configSavedHandler = (res) => {
      if (!statusEl || !statusEl.isConnected) return;
      if (res && res.ok) {
        statusEl.textContent = '✓ 已保存，正在热重载…';
        statusEl.setAttribute('data-ok', '1');
        setTimeout(() => closeDrawer(), 900);
      } else {
        statusEl.textContent = `保存失败: ${(res && res.error) || 'daemon 未就绪'}`;
        statusEl.removeAttribute('data-ok');
      }
      if (saveBtn) saveBtn.disabled = false;
    };
    window.__ag_on_config_saved = configSavedHandler;

    // 任何窗口保存配置后，daemon 广播最新配置到所有窗口；本抽屉同步回显，保证多客户端设置一致
    window.__ag_on_config_broadcast = (cfg) => {
      if (!drawer || !drawer.classList.contains('ag-open')) return;
      try {
        const presetSel = drawer.querySelector('#ag-sd-preset');
        const ctxSel = drawer.querySelector('#ag-sd-ctx-limit');
        const fontSel = drawer.querySelector('#ag-sd-fontsize');
        if (presetSel && cfg.preset) presetSel.value = cfg.preset;
        if (ctxSel) ctxSel.value = cfg.contextLimit === 'auto' ? 'auto' : String(cfg.contextLimit || 256000);
        if (fontSel) fontSel.value = (cfg.themeVars || {})['--ag-chat-font-size'] || '';
        drawer.querySelectorAll('input[data-mod]').forEach((el) => {
          el.checked = !!(cfg.modules || {})[el.getAttribute('data-mod')];
        });
        drawer.querySelectorAll('input[data-cf]').forEach((el) => {
          const key = el.getAttribute('data-cf');
          const val = (cfg.customFeatures || {})[key];
          el.checked = val !== undefined ? val : el.defaultChecked;
        });
      } catch {}
    };

    saveBtn.addEventListener('click', () => {
      const preset = drawer.querySelector('#ag-sd-preset').value;
      const ctxVal = drawer.querySelector('#ag-sd-ctx-limit').value;
      const fontSize = drawer.querySelector('#ag-sd-fontsize').value;
      const modules = {};
      const customFeatures = {};
      drawer.querySelectorAll('input[data-mod]').forEach((el) => {
        modules[el.getAttribute('data-mod')] = el.checked;
      });
      drawer.querySelectorAll('input[data-cf]').forEach((el) => {
        customFeatures[el.getAttribute('data-cf')] = el.checked;
      });
      const patch = {
        preset,
        contextLimit: ctxVal === 'auto' ? 'auto' : Number(ctxVal),
        modules,
        customFeatures,
        themeVars: { '--ag-chat-font-size': fontSize || null }
      };
      if (typeof ctx.saveConfig !== 'function' || !ctx.saveConfig(patch)) {
        statusEl.textContent = '当前 daemon 不支持在线保存，请手动编辑 user/config.json';
        return;
      }
      saveBtn.disabled = true;
      statusEl.textContent = '正在写入配置…';
    });

    outsideHandler = (e) => {
      if (!drawer.classList.contains('ag-open')) return;
      const btn = document.getElementById('ag-settings-drawer-btn');
      const ringPop = document.getElementById('ag-ctx-ring-popover');
      if (drawer.contains(e.target) || (btn && btn.contains(e.target)) || (ringPop && ringPop.contains(e.target))) return;
      closeDrawer();
    };
    document.addEventListener('click', outsideHandler);
    return drawer;
  }

  function openSettingsDrawer() {
    if (!ENABLE_SETTINGS_DRAWER) return;
    const drawer = ensureDrawer();
    const btn = document.getElementById('ag-settings-drawer-btn');
    if (btn) {
      const r = btn.getBoundingClientRect();
      drawer.style.top = `${Math.round(r.bottom + 8)}px`;
      drawer.style.right = `${Math.max(12, Math.round(window.innerWidth - r.right))}px`;
    } else {
      drawer.style.top = '48px';
      drawer.style.right = '16px';
    }
    drawer.classList.toggle('ag-open');
  }

  function ensureSettingsButton() {
    let btn = document.getElementById('ag-settings-drawer-btn');
    if (!ENABLE_SETTINGS_DRAWER) {
      if (btn) btn.remove();
      const d = document.getElementById('ag-settings-drawer');
      if (d) d.remove();
      return;
    }
    const moreBtn = document.querySelector('[data-testid="titlebar-more-actions"]');
    if (!moreBtn || !moreBtn.parentElement) return;
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'ag-settings-drawer-btn';
      btn.type = 'button';
      btn.title = '主题微调快捷面板（免改 JSON）';
      btn.setAttribute('aria-label', '主题微调快捷面板');
      btn.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' +
        '</svg>';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openSettingsDrawer();
      });
      const anchor = document.getElementById('ag-export-md-wrap') || moreBtn;
      moreBtn.parentElement.insertBefore(btn, anchor);
    }
  }

  API.ensureSettingsButton = ensureSettingsButton;
  API.openSettingsDrawer = openSettingsDrawer;
  ctx.onCleanup(() => {
    if (outsideHandler) document.removeEventListener('click', outsideHandler);
    if (window.__ag_on_config_saved === configSavedHandler) window.__ag_on_config_saved = null;
    const d = document.getElementById('ag-settings-drawer');
    if (d) d.remove();
    const b = document.getElementById('ag-settings-drawer-btn');
    if (b) b.remove();
  });
})(window.__AG_PATCH_CTX__);
