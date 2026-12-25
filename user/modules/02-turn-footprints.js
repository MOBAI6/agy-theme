/**
 * module: 02-turn-footprints.js
 * 每轮回复底部的轮次级精准微足迹 (Turn Footprint)
 */
((ctx) => {
  const API = window.__AG_MOD_API__;
  if (!API) return;
  const { ENABLE_TURN_FOOTPRINTS, formatTokens } = API;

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

      const cardSig = isTurnSummary
        ? `T${turn.turnNo}:${turn.steps}:${turn.outTok}:${turn.tps}`
        : `G${turn.idx}:${turn.outTok}:${turn.tps}`;
      if (card.getAttribute('data-ag-fp-sig') === cardSig) continue;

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

  API.enhanceTurnFootprints = enhanceTurnFootprints;
})(window.__AG_PATCH_CTX__);
