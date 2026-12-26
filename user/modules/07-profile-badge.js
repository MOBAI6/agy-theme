/**
 * module: 07-profile-badge.js
 * 多账号窗口色标区分：在标题栏右侧渲染极简小圆点与短标签（agy 暖红 / agy2 蓝 / agy3 绿 / agy4 琥珀 / agy5 紫 / agy6 青）
 */
((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { ENABLE_PROFILE_BADGE } = API;

  const PROFILE_STYLES = {
    stable: { label: 'agy', color: '#c2410c' },
    insiders: { label: 'Insiders', color: '#7c3aed' },
    'profile-acc2': { label: 'agy2', color: '#2563eb' },
    'profile-acc3': { label: 'agy3', color: '#059669' },
    'profile-acc4': { label: 'agy4', color: '#d97706' },
    'profile-acc5': { label: 'agy5', color: '#7c3aed' },
    'profile-acc6': { label: 'agy6', color: '#0891b2' }
  };

  function resolveMeta(channel) {
    if (PROFILE_STYLES[channel]) return PROFILE_STYLES[channel];
    if (typeof channel === 'string' && channel.startsWith('profile-')) {
      const raw = channel.slice(8);
      const m = raw.match(/^acc(\d+)$/i);
      return { label: m ? `agy${m[1]}` : raw, color: '#0891b2' };
    }
    return { label: 'agy', color: '#c2410c' };
  }

  function ensureProfileBadge() {
    let badge = document.getElementById('ag-profile-badge');
    if (!ENABLE_PROFILE_BADGE) {
      if (badge) badge.remove();
      return;
    }
    const moreBtn = document.querySelector('[data-testid="titlebar-more-actions"]');
    if (!moreBtn || !moreBtn.parentElement) return;

    const channel = ctx.profileChannel || window.__ag_profile_channel || 'stable';
    const meta = resolveMeta(channel);

    if (!badge) {
      badge = document.createElement('span');
      badge.id = 'ag-profile-badge';
      badge.innerHTML = `<span class="ag-pb-dot"></span><span class="ag-pb-label"></span>`;
      const anchor =
        document.getElementById('ag-settings-drawer-btn') ||
        document.getElementById('ag-export-md-wrap') ||
        moreBtn;
      moreBtn.parentElement.insertBefore(badge, anchor);
    }
    badge.style.setProperty('--ag-pb-color', meta.color);
    badge.setAttribute('data-profile', channel);
    badge.title = `当前窗口账号环境：${channel}`;
    const lbl = badge.querySelector('.ag-pb-label');
    if (lbl && lbl.textContent !== meta.label) lbl.textContent = meta.label;
  }

  API.ensureProfileBadge = ensureProfileBadge;
  ctx.onCleanup(() => {
    const b = document.getElementById('ag-profile-badge');
    if (b) b.remove();
  });
})(window.__AG_PATCH_CTX__);
