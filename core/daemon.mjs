#!/usr/bin/env node
/**
 * chuanban-antigravity-theme-patch · CDP Theme & Live Metrics Daemon (core/daemon.mjs)
 *
 * 架构特性（v5.1.5）：
 * 1. 动态 Node 分级：
 *    - Node >= 22.0：完整启用昼夜双模式独立主题（暖纸浅色 + 官方 onyx 深色）、四层字体、输入框三态、1094条汉化、死锁自愈。
 *    - Node >= 22.13：动态 `await import('node:sqlite')` 解锁底部实时会话指标胶囊（O(1) 增量尾行解析）；低版本优雅降级绝不崩溃。
 * 2. 模块化与热重载：
 *    - 周期性检测 `user/config.json`、`user/custom.css`、`user/i18n.override.json`、`user/custom.js` 的 mtime，
 *      用户或对方 Agent 修改 `user/` 层后 2.5 秒内自动重新构建签名并热更新至所有打开的 Antigravity 窗口。
 * 3. 双通道同进程共生：
 *    - 默认 `channel: "auto"` 同时探测 Stable 与 Insiders 调试端口（亦可通过 `--channel stable|insiders` 锁定单通道）。
 * 4. 安全模式隔离：
 *    - 支持 `--safe-mode` 启动参数，一键绕过 `user/` 改装层，仅加载 `core/` 黄金内核用于故障定界。
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CORE_DIR = path.join(ROOT_DIR, 'core');
const USER_DIR = path.join(ROOT_DIR, 'user');

// ============================================================================
// 0. 动态探测 node:sqlite（Node >= 22.13 自动解锁，低版本优雅降级）
// ============================================================================
let DatabaseSync = null;
try {
  const sqliteMod = await import('node:sqlite').catch(() => null);
  if (sqliteMod && typeof sqliteMod.DatabaseSync === 'function') {
    DatabaseSync = sqliteMod.DatabaseSync;
  }
} catch {
  DatabaseSync = null;
}

// ============================================================================
// 1. CLI 参数解析（同时兼容 --flag value 与 --flag=value）与跨平台路径探测
// ============================================================================
const args = process.argv.slice(2);
const hasFlag = (f) => args.some((a) => a === f || a.startsWith(f + '='));
function getArg(flag, fallback = null) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(flag + '=')) return args[i].slice(flag.length + 1);
  }
  return fallback;
}

const SAFE_MODE = hasFlag('--safe-mode');
const RUN_ONCE = hasFlag('--once');
const CLI_CHANNEL = getArg('--channel', null);

function readJsonSafe(filePath, fallback = {}) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function readTextSafe(filePath, fallback = '') {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return fallback;
  }
}

function resolveChannelPaths(singleChannel = 'stable', userCfg = {}) {
  const home = os.homedir();
  const isInsiders = singleChannel === 'insiders';
  const appDirName = isInsiders ? 'Antigravity - Insiders' : 'Antigravity';
  const geminiSubDir = isInsiders ? '.gemini/antigravity-insiders' : '.gemini/antigravity';

  let defaultPortFile;
  if (process.platform === 'darwin') {
    defaultPortFile = path.join(home, 'Library', 'Application Support', appDirName, 'DevToolsActivePort');
  } else if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    defaultPortFile = path.join(appData, appDirName, 'DevToolsActivePort');
  } else {
    const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
    defaultPortFile = path.join(xdgConfig, appDirName, 'DevToolsActivePort');
  }

  const defaultConvDir = path.join(home, geminiSubDir, 'conversations');
  const dotDir = path.join(home, isInsiders ? '.antigravity-insiders' : '.antigravity');
  const argvPath = path.join(dotDir, 'argv.json');
  let fallbackPort = isInsiders ? 9223 : 9222;
  try {
    if (fs.existsSync(argvPath)) {
      const stripped = fs
        .readFileSync(argvPath, 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
      const m = stripped.match(/"remote-debugging-port"\s*:\s*(\d+)/);
      if (m && parseInt(m[1], 10) > 0) fallbackPort = parseInt(m[1], 10);
    }
  } catch {}

  const portFile = getArg('--port-file', userCfg.portFile || defaultPortFile);
  const channelInstalled =
    fs.existsSync(portFile) || fs.existsSync(path.dirname(defaultPortFile)) || fs.existsSync(dotDir);

  return {
    channel: singleChannel,
    portFile,
    fallbackPort: Number(userCfg.fallbackPort) > 0 ? Number(userCfg.fallbackPort) : fallbackPort,
    channelInstalled,
    conversationsDir: getArg('--conversations-dir', userCfg.conversationsDir || defaultConvDir)
  };
}

function resolveActiveChannelEndpoints(channelMode = 'auto', userCfg = {}) {
  const home = os.homedir();
  const explicitPortFile = getArg('--port-file', userCfg.portFile || '');
  const endpoints = [];

  if (explicitPortFile) {
    const ch = channelMode === 'insiders' ? 'insiders' : 'stable';
    endpoints.push(resolveChannelPaths(ch, userCfg));
  } else if (channelMode === 'stable') {
    endpoints.push(resolveChannelPaths('stable', userCfg));
  } else if (channelMode === 'insiders') {
    endpoints.push(resolveChannelPaths('insiders', userCfg));
  } else {
    endpoints.push(resolveChannelPaths('stable', userCfg));
    endpoints.push(resolveChannelPaths('insiders', userCfg));
  }

  // 动态自动发现 ~/.agy-profiles/ (acc2, acc3...) 的 DevToolsActivePort（全平台兼容）
  const profilesDir = path.join(home, '.agy-profiles');
  if (fs.existsSync(profilesDir)) {
    try {
      const subs = fs.readdirSync(profilesDir, { withFileTypes: true });
      for (const ent of subs) {
        if (ent.isDirectory()) {
          const profBase = path.join(profilesDir, ent.name);
          let accPortFile;
          if (process.platform === 'darwin') {
            accPortFile = path.join(profBase, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort');
          } else if (process.platform === 'win32') {
            accPortFile = path.join(profBase, 'AppData', 'Roaming', 'Antigravity', 'DevToolsActivePort');
          } else {
            accPortFile = path.join(profBase, '.config', 'Antigravity', 'DevToolsActivePort');
          }
          const accConvDir = path.join(profBase, '.gemini', 'antigravity', 'conversations');
          endpoints.push({
            channel: `profile-${ent.name}`,
            portFile: accPortFile,
            fallbackPort: null,
            channelInstalled: true,
            conversationsDir: accConvDir
          });
        }
      }
    } catch {}
  }

  return endpoints;
}

// ============================================================================
// 2. 动态构建注入载荷（支持 core/ + user/ 实时合并与热更新签名）
// ============================================================================
const BASE_VERSION = '20261225-v5.2.0';
let cachedBundleSig = '';
let cachedInjectScript = '';
let cachedPatchVersion = '';
let activeConfig = {
  enabled: true,
  channel: 'auto',
  preset: 'high-contrast',
  contextLimit: 256000,
  modules: {
    i18n: true,
    metrics: true,
    composerWaxSeal: true,
    deadlockHealer: true,
    zoomShortcuts: true,
    customCss: true,
    customJs: true
  },
  themeVars: {},
  allowedOrigins: ['http://127.0.0.1', 'https://127.0.0.1', 'http://localhost', 'https://localhost', 'vscode-file://'],
  endpoints: []
};

function getFileMtimeSig(filePath) {
  try {
    const st = fs.statSync(filePath, { throwIfNoEntry: false });
    return st ? `${st.mtimeMs}:${st.size}` : '0:0';
  } catch {
    return '0:0';
  }
}

function normalizeOverrideDict(rawObj) {
  if (!rawObj || typeof rawObj !== 'object') return {};
  const source = rawObj.exact && typeof rawObj.exact === 'object' ? rawObj.exact : rawObj;
  const clean = {};
  for (const [k, v] of Object.entries(source)) {
    if (k.startsWith('_')) continue;
    if (typeof v === 'string') {
      clean[k] = v;
    }
  }
  return clean;
}

function listSortedUserModuleFiles(subdir, ext) {
  const dir = path.join(USER_DIR, subdir);
  if (!fs.existsSync(dir)) return [];
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((ent) => ent.isFile() && ent.name.endsWith(ext) && !ent.name.includes('.local.'))
      .map((ent) => path.join(dir, ent.name))
      .sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
  } catch {
    return [];
  }
}

function readUserLayers(entryFile, subdir, ext, localOverrideFile) {
  const chunks = [];
  const mainText = readTextSafe(path.join(USER_DIR, entryFile), '');
  if (mainText && mainText.trim()) chunks.push(mainText);
  const modFiles = listSortedUserModuleFiles(subdir, ext);
  for (const fp of modFiles) {
    const txt = readTextSafe(fp, '');
    if (txt && txt.trim()) chunks.push(`\n/* --- module: ${path.basename(fp)} --- */\n` + txt);
  }
  const localPath = path.join(USER_DIR, localOverrideFile);
  if (fs.existsSync(localPath)) {
    const localTxt = readTextSafe(localPath, '');
    if (localTxt && localTxt.trim()) chunks.push(`\n/* --- local: ${localOverrideFile} --- */\n` + localTxt);
  }
  return chunks.join('\n');
}

function rebuildBundleIfNeeded() {
  const coreFiles = [
    path.join(CORE_DIR, 'theme.css'),
    path.join(CORE_DIR, 'i18n.json'),
    path.join(CORE_DIR, 'runtime.js')
  ];
  const userFiles = SAFE_MODE
    ? []
    : [
        path.join(USER_DIR, 'config.json'),
        path.join(USER_DIR, 'custom.css'),
        path.join(USER_DIR, 'custom.local.css'),
        path.join(USER_DIR, 'i18n.override.json'),
        path.join(USER_DIR, 'custom.js'),
        path.join(USER_DIR, 'custom.local.js'),
        ...listSortedUserModuleFiles('modules', '.css'),
        ...listSortedUserModuleFiles('modules', '.js')
      ];

  const sig = [...coreFiles, ...userFiles].map(getFileMtimeSig).join('|') + `|safe:${SAFE_MODE}|cli:${CLI_CHANNEL || ''}`;
  if (sig === cachedBundleSig && cachedInjectScript) {
    return false;
  }

  const userCfg = SAFE_MODE ? {} : readJsonSafe(path.join(USER_DIR, 'config.json'), {});
  const enabled = SAFE_MODE ? true : userCfg.enabled !== false;
  const channel = CLI_CHANNEL || userCfg.channel || 'auto';
  const preset = userCfg.preset || 'high-contrast';
  const contextLimit = Number(userCfg.contextLimit) > 0 ? Number(userCfg.contextLimit) : 256000;

  const rawModules = Object.assign({}, userCfg.features || {}, userCfg.modules || {});
  if (typeof rawModules.metricsCapsule === 'boolean' && typeof rawModules.metrics !== 'boolean') {
    rawModules.metrics = rawModules.metricsCapsule;
  }
  const modules = Object.assign(
    {
      i18n: true,
      metrics: true,
      composerWaxSeal: true,
      deadlockHealer: true,
      zoomShortcuts: true,
      customCss: true,
      customJs: true
    },
    rawModules
  );
  if (!DatabaseSync) {
    modules.metrics = false;
  }
  modules.metricsCapsule = modules.metrics;

  const customFeatures = !SAFE_MODE && userCfg.customFeatures && typeof userCfg.customFeatures === 'object' ? userCfg.customFeatures : {};
  const themeVars = !SAFE_MODE && userCfg.themeVars && typeof userCfg.themeVars === 'object' ? userCfg.themeVars : {};
  const endpoints = resolveActiveChannelEndpoints(channel, userCfg);

  const normalizedSelectors = Object.assign({}, userCfg.selectors || {});
  if (
    normalizedSelectors.branchPillInBox &&
    !String(normalizedSelectors.branchPillInBox).includes('project-branch-picker')
  ) {
    delete normalizedSelectors.branchPillInBox;
  }
  if (normalizedSelectors.homeGreeting && !String(normalizedSelectors.homeGreeting).includes('home-splash-content')) {
    delete normalizedSelectors.homeGreeting;
  }
  if (
    typeof normalizedSelectors.excludeI18n === 'string' &&
    normalizedSelectors.excludeI18n.trim() &&
    !normalizedSelectors.excludeI18n.includes('.monaco-editor')
  ) {
    normalizedSelectors.excludeI18n +=
      ', .monaco-editor, .monaco-diff-editor, .xterm, [data-markdown-root], [data-testid="user-message-content"], .agy-user-bubble, [class*="onyx-key"]';
  }

  activeConfig = {
    enabled,
    channel,
    preset,
    contextLimit,
    modules,
    customFeatures,
    themeVars,
    selectors: normalizedSelectors,
    allowedOrigins: Array.isArray(userCfg.allowedOrigins)
      ? userCfg.allowedOrigins
      : ['http://127.0.0.1', 'https://127.0.0.1', 'http://localhost', 'https://localhost', 'vscode-file://'],
    endpoints
  };

  const baseCss = readTextSafe(path.join(CORE_DIR, 'theme.css'), '');
  const customCss = !SAFE_MODE && modules.customCss ? readUserLayers('custom.css', 'modules', '.css', 'custom.local.css') : '';

  // 仅在启用 i18n 模块时加载并注入词典，关闭时直传 {} 节省 ~68KB/窗口并让 dictCount 真实反映为 0
  let mergedDict = {};
  if (modules.i18n) {
    const baseDict = readJsonSafe(path.join(CORE_DIR, 'i18n.json'), {});
    const rawOverrideDict = !SAFE_MODE ? readJsonSafe(path.join(USER_DIR, 'i18n.override.json'), {}) : {};
    const overrideDict = normalizeOverrideDict(rawOverrideDict);
    mergedDict = Object.assign({}, baseDict, overrideDict);
  }

  const customJs = !SAFE_MODE && modules.customJs ? readUserLayers('custom.js', 'modules', '.js', 'custom.local.js') : '';
  const runtimeTemplate = readTextSafe(path.join(CORE_DIR, 'runtime.js'), '');

  const hash = crypto
    .createHash('sha256')
    .update(String(enabled))
    .update(runtimeTemplate)
    .update(baseCss)
    .update(customCss)
    .update(JSON.stringify(mergedDict))
    .update(customJs)
    .update(
      JSON.stringify({
        preset,
        contextLimit,
        modules,
        customFeatures,
        themeVars,
        selectors: activeConfig.selectors
      })
    )
    .digest('hex')
    .slice(0, 8);

  const channelTag = channel === 'insiders' ? 'insiders' : 'stable';
  cachedPatchVersion = `${BASE_VERSION}-${channelTag}-${hash}`;

  const bootPayload = {
    version: cachedPatchVersion,
    platform: process.platform,
    enabled,
    preset,
    cssText: baseCss,
    customCss,
    themeVars,
    i18nDict: mergedDict,
    modules,
    selectors: activeConfig.selectors,
    config: {
      enabled,
      channel,
      preset,
      contextLimit,
      modules,
      customFeatures,
      themeVars
    },
    customJs
  };

  cachedInjectScript = runtimeTemplate.replace('})(__AG_BOOT_PAYLOAD__);', () => `})(${JSON.stringify(bootPayload)});`);
  cachedBundleSig = sig;
  return true;
}

rebuildBundleIfNeeded();

// ============================================================================
// 3. 单实例 PID 锁（全平台进程命令校验防误杀）与日志轮转限制
// ============================================================================
function isConfirmedDaemonPid(pid) {
  if (!pid || pid <= 0 || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  if (process.platform === 'win32') {
    try {
      const res = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
        windowsHide: true,
        encoding: 'utf8',
        timeout: 1500
      });
      const out = String(res.stdout || '').toLowerCase();
      if (!out.includes('node.exe')) return false;
    } catch {
      return false;
    }
  } else {
    try {
      const res = spawnSync('ps', ['-p', String(pid), '-o', 'command='], {
        encoding: 'utf8',
        timeout: 1000
      });
      const out = String(res.stdout || '').trim();
      if (!/node/i.test(out) || !/daemon\.mjs|antigravity-font-daemon|theme-patch/i.test(out)) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

function trimLogFile(logPath, maxBytes = 2 * 1024 * 1024, keepBytes = 100 * 1024) {
  try {
    if (!fs.existsSync(logPath)) return;
    const st = fs.statSync(logPath);
    if (st.size > maxBytes) {
      const fd = fs.openSync(logPath, 'r');
      const buf = Buffer.alloc(keepBytes);
      fs.readSync(fd, buf, 0, keepBytes, st.size - keepBytes);
      fs.closeSync(fd);
      fs.writeFileSync(logPath, buf);
    }
  } catch {}
}

const pidKey = CLI_CHANNEL || 'default';
const PID_FILE = path.join(os.tmpdir(), `ag-theme-daemon-${pidKey}.pid`);
if (!RUN_ONCE) {
  try {
    trimLogFile(path.join(os.tmpdir(), 'antigravity-font-daemon.log'));
    trimLogFile(path.join(os.tmpdir(), 'antigravity-font-daemon.err'));
    if (fs.existsSync(PID_FILE)) {
      const oldPid = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
      if (isConfirmedDaemonPid(oldPid)) {
        try {
          process.kill(oldPid, 'SIGTERM');
        } catch {}
      }
    }
    fs.writeFileSync(PID_FILE, String(process.pid), 'utf8');
    const cleanPid = () => {
      try {
        if (fs.existsSync(PID_FILE) && fs.readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) {
          fs.unlinkSync(PID_FILE);
        }
      } catch {}
    };
    process.on('exit', cleanPid);
    process.on('SIGINT', () => {
      cleanPid();
      process.exit(0);
    });
    process.on('SIGTERM', () => {
      cleanPid();
      process.exit(0);
    });
  } catch {}
}

// ============================================================================
// 4. SQLite + Protobuf 实时会话指标解析器（读取 ~/.gemini/antigravity/conversations/<id>.db）
// ============================================================================
const metricsCache = new Map(); // dbPath -> { sig, payload }
const incrementalMetricsMap = new Map(); // dbPath -> { rowCount, maxIdx, userStepsCount, lastUserStepIdx, items, validItems, totalIn, totalCache, totalOut, totalThink, totalResp }
const MAX_METRICS_CACHE_SIZE = 30;

function setMetricsCache(dbPath, entry) {
  if (metricsCache.has(dbPath)) metricsCache.delete(dbPath);
  metricsCache.set(dbPath, entry);
  if (metricsCache.size > MAX_METRICS_CACHE_SIZE) {
    const oldestKey = metricsCache.keys().next().value;
    if (oldestKey) {
      metricsCache.delete(oldestKey);
      incrementalMetricsMap.delete(oldestKey);
    }
  }
}

function setIncrementalMetrics(dbPath, state) {
  if (incrementalMetricsMap.has(dbPath)) incrementalMetricsMap.delete(dbPath);
  incrementalMetricsMap.set(dbPath, state);
  if (incrementalMetricsMap.size > MAX_METRICS_CACHE_SIZE) {
    const oldestKey = incrementalMetricsMap.keys().next().value;
    if (oldestKey) incrementalMetricsMap.delete(oldestKey);
  }
}

function parseProto(buf) {
  let i = 0;
  const out = new Map();
  while (i < buf.length) {
    let tag = 0;
    let shift = 0;
    while (i < buf.length) {
      const b = buf[i++];
      tag |= (b & 0x7f) << shift;
      if (!(b & 0x80)) break;
      shift += 7;
    }
    const fn = tag >>> 3;
    const wt = tag & 7;
    if (fn <= 0 || fn > 10000) break;
    if (wt === 0) {
      let val = 0;
      let s = 0;
      while (i < buf.length) {
        const b = buf[i++];
        val += (b & 0x7f) * Math.pow(2, s);
        if (!(b & 0x80)) break;
        s += 7;
      }
      out.set(fn, val);
    } else if (wt === 2) {
      let len = 0;
      let s = 0;
      while (i < buf.length) {
        const b = buf[i++];
        len |= (b & 0x7f) << s;
        if (!(b & 0x80)) break;
        s += 7;
      }
      if (len < 0 || i + len > buf.length) break;
      out.set(fn, buf.subarray(i, i + len));
      i += len;
    } else if (wt === 1) {
      if (i + 8 > buf.length) break;
      out.set(fn, buf.subarray(i, i + 8));
      i += 8;
    } else if (wt === 5) {
      if (i + 4 > buf.length) break;
      out.set(fn, buf.subarray(i, i + 4));
      i += 4;
    } else {
      break;
    }
  }
  return out;
}

function fmtTok(n) {
  if (!n || n <= 0) return '0';
  if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
  if (n >= 10000) return Math.round(n / 1000) + 'k';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(n);
}

function fmtNum(n) {
  return (n || 0).toLocaleString('en-US');
}

// ============================================================================
// 4.1 全局 Token 跨会话冷热分层增量缓存与多时间维度聚合引擎
// ============================================================================
const globalDbFileCache = new Map(); // dbPath -> { mtimeMs, size, maxTs, sum, records }
const globalDirMtimeCache = new Map(); // dir -> mtimeMs
let cachedAllDbPaths = [];
let lastFullDirWalkTime = 0;
let cachedGlobalTokenStats = null;
let lastGlobalScanTime = 0;
const GLOBAL_SCAN_THROTTLE_MS = 10000; // 10 秒节流
const FULL_WALK_INTERVAL_MS = 300000; // 5 分钟全目录保底校验一次
const COLD_ARCHIVE_AGE_MS = 48 * 3600 * 1000; // 超过 48 小时未变动的库归入冷基线，跳过日常 statSync

function resolveAllConversationsDirs(primaryDir) {
  const dirs = new Set();
  if (primaryDir && fs.existsSync(primaryDir)) {
    dirs.add(path.resolve(primaryDir));
  }
  const home = os.homedir();

  // 1. 标准 ~/.gemini 下的各种客户端与 CLI 路径
  const standardSubs = [
    '.gemini/antigravity/conversations',
    '.gemini/antigravity-cli/conversations',
    '.gemini/antigravity-ide/conversations'
  ];
  for (const sub of standardSubs) {
    const p = path.join(home, sub);
    if (fs.existsSync(p)) dirs.add(path.resolve(p));
  }

  // 2. 动态探测 ~/.agy-profiles 下的多账号隔离区 (acc2, acc3, ...)
  const profilesDir = path.join(home, '.agy-profiles');
  if (fs.existsSync(profilesDir)) {
    try {
      const subs = fs.readdirSync(profilesDir, { withFileTypes: true });
      for (const ent of subs) {
        if (ent.isDirectory()) {
          const cliConv = path.join(profilesDir, ent.name, '.gemini', 'antigravity-cli', 'conversations');
          if (fs.existsSync(cliConv)) dirs.add(path.resolve(cliConv));
          const guiConv = path.join(profilesDir, ent.name, '.gemini', 'antigravity', 'conversations');
          if (fs.existsSync(guiConv)) dirs.add(path.resolve(guiConv));
        }
      }
    } catch {}
  }

  return Array.from(dirs);
}

function getGlobalTokenStats(conversationsDir) {
  if (!DatabaseSync || !conversationsDir) return null;
  const now = Date.now();
  if (cachedGlobalTokenStats && now - lastGlobalScanTime < GLOBAL_SCAN_THROTTLE_MS) {
    return cachedGlobalTokenStats;
  }

  const allDirs = resolveAllConversationsDirs(conversationsDir);
  let needDirWalk = now - lastFullDirWalkTime >= FULL_WALK_INTERVAL_MS || cachedAllDbPaths.length === 0;
  if (!needDirWalk) {
    for (let i = 0; i < allDirs.length; i++) {
      try {
        const dst = fs.statSync(allDirs[i], { throwIfNoEntry: false });
        if (!dst || globalDirMtimeCache.get(allDirs[i]) !== dst.mtimeMs) {
          needDirWalk = true;
          break;
        }
      } catch {
        needDirWalk = true;
        break;
      }
    }
  }

  if (needDirWalk) {
    const nextPaths = [];
    for (let dIdx = 0; dIdx < allDirs.length; dIdx++) {
      const dir = allDirs[dIdx];
      try {
        const dst = fs.statSync(dir, { throwIfNoEntry: false });
        if (dst) globalDirMtimeCache.set(dir, dst.mtimeMs);
        const names = fs.readdirSync(dir).filter((f) => f.endsWith('.db') && !f.includes('-journal'));
        for (let nIdx = 0; nIdx < names.length; nIdx++) {
          nextPaths.push(path.join(dir, names[nIdx]));
        }
      } catch {}
    }
    cachedAllDbPaths = nextPaths;
    lastFullDirWalkTime = now;
  }

  const activePaths = new Set(cachedAllDbPaths);
  const hotThreshold = now - COLD_ARCHIVE_AGE_MS;

  for (let fIdx = 0; fIdx < cachedAllDbPaths.length; fIdx++) {
    const filePath = cachedAllDbPaths[fIdx];
    const cached = globalDbFileCache.get(filePath);
    // 冷库跳过 statSync（仅在 5 分钟保底全扫或目录变动后由冷转热检查时再校验一次）
    if (cached && !needDirWalk && cached.mtimeMs < hotThreshold) {
      continue;
    }

    let st = null;
    try {
      st = fs.statSync(filePath, { throwIfNoEntry: false });
    } catch {
      continue;
    }
    if (!st) continue;

    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
      continue;
    }

    let db = null;
    try {
      db = new DatabaseSync(filePath, { readOnly: true, timeout: 150 });
      const steps = db.prepare('SELECT idx, metadata FROM steps WHERE step_type = 15 ORDER BY idx ASC').all();
      const timestamps = [];
      for (let sIdx = 0; sIdx < steps.length; sIdx++) {
        const sm = steps[sIdx].metadata;
        if (sm) {
          const p = parseProto(sm);
          const tsBuf = p.get(1);
          if (tsBuf) {
            const sec = parseProto(tsBuf).get(1);
            if (sec && sec > 1700000000) timestamps.push(sec * 1000);
          }
        }
      }

      const gens = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx ASC').all();
      const records = [];
      const sum = { inTok: 0, outTok: 0, cacheRead: 0, thinkTok: 0, respTok: 0, calls: 0 };
      let maxTs = 0;
      for (let i = 0; i < gens.length; i++) {
        const top = parseProto(gens[i].data);
        const chat = top.has(1) ? parseProto(top.get(1)) : null;
        if (!chat) continue;
        const usage = chat.has(4) ? parseProto(chat.get(4)) : null;
        if (!usage) continue;
        const inTok = usage.get(2) || 0;
        const outTok = usage.get(3) || 0;
        const cacheRead = usage.get(5) || 0;
        const thinkTok = usage.get(9) || 0;
        const respTok = usage.get(10) || 0;
        if (inTok === 0 && outTok === 0 && cacheRead === 0) continue;

        const ts =
          (i < timestamps.length ? timestamps[i] : null) ||
          (timestamps.length > 0 ? timestamps[timestamps.length - 1] : st.mtimeMs) ||
          now;
        if (ts > maxTs) maxTs = ts;
        sum.inTok += inTok;
        sum.outTok += outTok;
        sum.cacheRead += cacheRead;
        sum.thinkTok += thinkTok;
        sum.respTok += respTok;
        sum.calls++;
        records.push({ ts, inTok, outTok, cacheRead, thinkTok, respTok });
      }

      globalDbFileCache.set(filePath, {
        mtimeMs: st.mtimeMs,
        size: st.size,
        maxTs,
        sum,
        records
      });
    } catch {
      // 遇到 SQLite 只读锁竞争时保留旧缓存
    } finally {
      try {
        db?.close();
      } catch {}
    }
  }

  for (const k of globalDbFileCache.keys()) {
    if (!activePaths.has(k)) {
      globalDbFileCache.delete(k);
    }
  }

  const nowDate = new Date();
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const dayOfWeek = (nowDate.getDay() + 6) % 7;
  const startOfWeek = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - dayOfWeek).getTime();
  const startOfMonth = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1).getTime();
  const startOfYear = new Date(nowDate.getFullYear(), 0, 1).getTime();

  const createBucket = () => ({ inTok: 0, outTok: 0, cacheRead: 0, thinkTok: 0, respTok: 0, calls: 0 });
  const buckets = {
    today: createBucket(),
    week: createBucket(),
    month: createBucket(),
    year: createBucket(),
    all: createBucket()
  };

  const addSum = (b, s) => {
    b.inTok += s.inTok;
    b.outTok += s.outTok;
    b.cacheRead += s.cacheRead;
    b.thinkTok += s.thinkTok;
    b.respTok += s.respTok;
    b.calls += s.calls;
  };

  const addRec = (b, r) => {
    b.inTok += r.inTok;
    b.outTok += r.outTok;
    b.cacheRead += r.cacheRead;
    b.thinkTok += r.thinkTok;
    b.respTok += r.respTok;
    b.calls++;
  };

  for (const entry of globalDbFileCache.values()) {
    const { sum, maxTs, records: list } = entry;
    if (sum && maxTs > 0 && maxTs < startOfYear) {
      // 去年及更早历史会话 O(1) 累加，不循环明细
      addSum(buckets.all, sum);
      continue;
    }
    if (sum && maxTs > 0 && maxTs < startOfMonth) {
      addSum(buckets.all, sum);
      for (let i = 0; i < list.length; i++) {
        if (list[i].ts >= startOfYear) addRec(buckets.year, list[i]);
      }
      continue;
    }
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      addRec(buckets.all, r);
      if (r.ts >= startOfYear) addRec(buckets.year, r);
      if (r.ts >= startOfMonth) addRec(buckets.month, r);
      if (r.ts >= startOfWeek) addRec(buckets.week, r);
      if (r.ts >= startOfToday) addRec(buckets.today, r);
    }
  }

  cachedGlobalTokenStats = buckets;
  lastGlobalScanTime = now;
  return buckets;
}

function getDbSignature(cascadeId, conversationsDir) {
  try {
    const dbPath = path.join(conversationsDir, `${cascadeId}.db`);
    const st = fs.statSync(dbPath, { throwIfNoEntry: false });
    if (!st) return null;
    const wst = fs.statSync(`${dbPath}-wal`, { throwIfNoEntry: false });
    const walSig = wst ? `${wst.mtimeMs}:${wst.size}` : '0:0';
    return `${st.mtimeMs}:${st.size}|${walSig}`;
  } catch {
    return null;
  }
}

function parseGenMetadataRow(r) {
  const top = parseProto(r.data);
  const chat = top.has(1) ? parseProto(top.get(1)) : new Map();
  const usage = chat.has(4) ? parseProto(chat.get(4)) : new Map();
  const ttftMap = chat.has(11) ? parseProto(chat.get(11)) : new Map();
  const streamMap = chat.has(12) ? parseProto(chat.get(12)) : new Map();

  const inTok = usage.get(2) || 0;
  const outTok = usage.get(3) || 0;
  const cacheRead = usage.get(5) || 0;
  const thinkTok = usage.get(9) || 0;
  const respTok = usage.get(10) || 0;
  const ttft = (ttftMap.get(1) || 0) + (ttftMap.get(2) || 0) / 1e9;
  const stream = (streamMap.get(1) || 0) + (streamMap.get(2) || 0) / 1e9;
  const rawModelId = chat.get(19);
  const rawModelName = chat.get(21);
  const modelId = rawModelId && rawModelId instanceof Uint8Array ? Buffer.from(rawModelId).toString('utf8') : '';
  const modelName = rawModelName && rawModelName instanceof Uint8Array ? Buffer.from(rawModelName).toString('utf8') : '';

  return {
    idx: r.idx,
    inTok,
    outTok,
    cacheRead,
    ctx: inTok + cacheRead,
    thinkTok,
    respTok,
    ttft,
    stream,
    totDur: ttft + stream,
    modelId,
    modelName
  };
}

function resolveModelContextLimit(modelId, modelName, currentCtx, configuredLimit = 256000) {
  if (configuredLimit && configuredLimit !== 'auto' && configuredLimit !== 256000) {
    return configuredLimit;
  }
  const tag = `${modelId || ''} ${modelName || ''}`.toLowerCase();
  if (/\b1m\b|1000k|1048576/.test(tag)) {
    return 1000000;
  }
  if (tag.includes('gemini') || tag.includes('hydrogen')) {
    return currentCtx > 512000 ? 1000000 : 512000;
  }
  if (tag.includes('claude') || tag.includes('sonnet') || tag.includes('opus') || tag.includes('haiku')) {
    return currentCtx > 210000 ? 512000 : 200000;
  }
  if (tag.includes('gpt') || tag.includes('codex')) {
    return currentCtx > 272000 ? 512000 : 272000;
  }
  return currentCtx > 256000 ? 512000 : 256000;
}

function escapeHtmlSafe(str) {
  return String(str || '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

function parseConversationMetrics(cascadeId, conversationsDir) {
  if (!DatabaseSync) return null;
  if (!cascadeId || !/^[0-9a-f-]{36}$/i.test(cascadeId)) return null;
  const dbPath = path.join(conversationsDir, `${cascadeId}.db`);
  const sig = getDbSignature(cascadeId, conversationsDir);
  if (!sig) return { cascadeId, hasData: false };

  const cached = metricsCache.get(dbPath);
  if (cached && cached.sig === sig) {
    return cached.payload;
  }

  const contextLimitTokens = activeConfig.contextLimit || 256000;
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true, timeout: 200 });
    const metaStat = db.prepare('SELECT COUNT(*) AS cnt, COALESCE(MAX(idx), -1) AS maxIdx FROM gen_metadata').get();
    const rowCount = metaStat?.cnt ?? 0;
    const maxIdx = metaStat?.maxIdx ?? -1;
    if (rowCount === 0 || maxIdx < 0) {
      db.close();
      db = null;
      incrementalMetricsMap.delete(dbPath);
      const emptyPayload = { cascadeId, hasData: false, sig };
      setMetricsCache(dbPath, { sig, payload: emptyPayload });
      return emptyPayload;
    }

    // 利用 idx_steps_step_type 覆盖索引直接在 SQLite C 引擎内完成聚合计数，0 数组分配
    // 注意：gen_metadata.idx 与 steps.idx 属于两套独立递增坐标系，绝不可混用！
    const userStat = db
      .prepare('SELECT COUNT(*) AS cnt, COALESCE(MAX(idx), -1) AS lastIdx FROM steps WHERE step_type = 14')
      .get();
    const lastUserStepIdx = userStat?.lastIdx ?? -1;
    const userStepsCount = userStat?.cnt ?? 0;
    const turnStat = db
      .prepare('SELECT COUNT(*) AS cnt FROM steps WHERE step_type = 15 AND idx > ?')
      .get(lastUserStepIdx);
    const rawTurnSteps = turnStat?.cnt ?? 0;

    // 统计每轮提问分别包含多少个规划/调用步数，供前端单轮微足迹 1:1 精准对齐
    const turnSeqRows = db
      .prepare('SELECT step_type FROM steps WHERE step_type IN (14, 15) ORDER BY idx ASC')
      .all();
    const turnStepCounts = [];
    for (let s = 0; s < turnSeqRows.length; s++) {
      if (turnSeqRows[s].step_type === 14) {
        turnStepCounts.push(0);
      } else if (turnStepCounts.length > 0) {
        turnStepCounts[turnStepCounts.length - 1]++;
      }
    }

    let inc = incrementalMetricsMap.get(dbPath);
    if (
      inc &&
      (rowCount < inc.rowCount ||
        maxIdx < inc.maxIdx ||
        userStepsCount < inc.userStepsCount ||
        lastUserStepIdx < inc.lastUserStepIdx ||
        (lastUserStepIdx !== inc.lastUserStepIdx && userStepsCount <= inc.userStepsCount))
    ) {
      inc = null;
    }

    if (inc) {
      const startIdx = inc.maxIdx;
      const deltaRows = db.prepare('SELECT idx, data FROM gen_metadata WHERE idx >= ? ORDER BY idx ASC').all(startIdx);
      while (inc.items.length > 0 && inc.items[inc.items.length - 1].idx >= startIdx) {
        const popped = inc.items.pop();
        inc.totalIn -= popped.inTok;
        inc.totalCache -= popped.cacheRead;
        inc.totalOut -= popped.outTok;
        inc.totalThink -= popped.thinkTok;
        inc.totalResp -= popped.respTok;
      }
      while (inc.validItems.length > 0 && inc.validItems[inc.validItems.length - 1].idx >= startIdx) {
        inc.validItems.pop();
      }
      if (inc.items.length + deltaRows.length === rowCount) {
        for (let i = 0; i < deltaRows.length; i++) {
          const p = parseGenMetadataRow(deltaRows[i]);
          inc.items.push(p);
          inc.totalIn += p.inTok;
          inc.totalCache += p.cacheRead;
          inc.totalOut += p.outTok;
          inc.totalThink += p.thinkTok;
          inc.totalResp += p.respTok;
          if (p.ctx > 0 || p.outTok > 0) {
            inc.validItems.push(p);
          }
        }
        inc.rowCount = rowCount;
        inc.maxIdx = maxIdx;
        inc.userStepsCount = userStepsCount;
        inc.lastUserStepIdx = lastUserStepIdx;
      } else {
        inc = null;
      }
    }

    if (!inc) {
      const rows = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx ASC').all();
      const items = [];
      const validItems = [];
      let totalIn = 0;
      let totalCache = 0;
      let totalOut = 0;
      let totalThink = 0;
      let totalResp = 0;
      for (let i = 0; i < rows.length; i++) {
        const p = parseGenMetadataRow(rows[i]);
        items.push(p);
        totalIn += p.inTok;
        totalCache += p.cacheRead;
        totalOut += p.outTok;
        totalThink += p.thinkTok;
        totalResp += p.respTok;
        if (p.ctx > 0 || p.outTok > 0) {
          validItems.push(p);
        }
      }
      inc = {
        rowCount: rows.length,
        maxIdx: rows.length > 0 ? rows[rows.length - 1].idx : -1,
        userStepsCount,
        lastUserStepIdx,
        items,
        validItems,
        totalIn,
        totalCache,
        totalOut,
        totalThink,
        totalResp
      };
    }

    db.close();
    db = null;
    setIncrementalMetrics(dbPath, inc);

    const { validItems: valid, totalIn, totalCache, totalOut, totalThink, totalResp } = inc;
    if (valid.length === 0) {
      const emptyPayload = { cascadeId, hasData: false, sig };
      setMetricsCache(dbPath, { sig, payload: emptyPayload });
      return emptyPayload;
    }

    // 从 valid 末尾按轮次步数切片聚合最近 30 轮完整回答指标，彻底消除单步与轮次气泡的错位
    const recentTurnCounts = turnStepCounts.slice(-30);
    const turnSummaries = [];
    let cursorEnd = valid.length;
    for (let t = recentTurnCounts.length - 1; t >= 0; t--) {
      const cnt = recentTurnCounts[t];
      if (cnt <= 0) {
        turnSummaries.unshift(null);
        continue;
      }
      const start = Math.max(0, cursorEnd - cnt);
      const slice = valid.slice(start, cursorEnd);
      cursorEnd = start;
      if (slice.length === 0) {
        turnSummaries.unshift(null);
        continue;
      }
      let tIn = 0;
      let tCache = 0;
      let tOut = 0;
      let tThink = 0;
      let tResp = 0;
      let tDur = 0;
      let tStreamDur = 0;
      let tStreamOut = 0;
      for (let j = 0; j < slice.length; j++) {
        const it = slice[j];
        tIn += it.inTok;
        tCache += it.cacheRead;
        tOut += it.outTok;
        tThink += it.thinkTok;
        tResp += it.respTok;
        tDur += it.totDur;
        if (it.stream >= 0.25 && it.outTok / it.stream <= 600) {
          tStreamDur += it.stream;
          tStreamOut += it.outTok;
        }
      }
      const tail = slice[slice.length - 1];
      const avgTps = tStreamDur > 0 ? Math.round(tStreamOut / tStreamDur) : (tDur > 0 ? Math.round(tOut / tDur) : 0);
      const totalCtxUsed = tIn + tCache;
      const avgCacheRate = totalCtxUsed > 0 ? Math.round((tCache / totalCtxUsed) * 100) : 0;
      turnSummaries.unshift({
        turnNo: turnStepCounts.length - (recentTurnCounts.length - 1 - t),
        steps: slice.length,
        inTok: tIn,
        cacheRead: tCache,
        outTok: tOut,
        thinkTok: tThink,
        respTok: tResp,
        ctx: tail.ctx,
        ttft: Number(slice[0].ttft.toFixed(1)),
        totDur: Number(tDur.toFixed(1)),
        tps: avgTps,
        cacheRate: avgCacheRate,
        modelName: tail.modelName || ''
      });
    }

    // 统计最后一条用户提问之后的模型规划步数，并从有效调用末尾切片汇总
    const turnSlice = rawTurnSteps > 0 ? valid.slice(-rawTurnSteps) : [];
    const turnSteps = turnSlice.length;
    let turnOut = 0;
    let turnThink = 0;
    let turnResp = 0;
    let turnDur = 0;
    for (let i = 0; i < turnSlice.length; i++) {
      turnOut += turnSlice[i].outTok;
      turnThink += turnSlice[i].thinkTok;
      turnResp += turnSlice[i].respTok;
      turnDur += turnSlice[i].totDur;
    }

    const last = valid[valid.length - 1];
    const resolvedContextLimit = resolveModelContextLimit(
      last.modelId,
      last.modelName,
      last.ctx,
      contextLimitTokens
    );
    const streamTps = last.stream >= 0.25 ? last.outTok / last.stream : 0;
    const e2eTps = last.totDur > 0 ? last.outTok / last.totDur : 0;
    const displayTps = streamTps > 0 && streamTps <= 600 ? streamTps : e2eTps;
    const ctxPct = Math.round((last.ctx / resolvedContextLimit) * 100);
    const ctxClass = ctxPct >= 90 ? 'ag-ctx-crit' : ctxPct >= 75 ? 'ag-ctx-warn' : 'ag-ctx-ok';
    const lastCacheRate = last.ctx > 0 ? ((last.cacheRead / last.ctx) * 100).toFixed(1) : '0.0';
    const sessionCacheRate = totalIn + totalCache > 0 ? ((totalCache / (totalIn + totalCache)) * 100).toFixed(1) : '0.0';
    const remainCtx = Math.max(0, resolvedContextLimit - last.ctx);
    const limitKStr =
      resolvedContextLimit >= 1000000
        ? resolvedContextLimit % 1000000 === 0
          ? `${resolvedContextLimit / 1000000}M`
          : `${(resolvedContextLimit / 1000000).toFixed(1)}M`
        : `${Math.round(resolvedContextLimit / 1000)}k`;
    const modelTagHtml = last.modelName ? ` · ${escapeHtmlSafe(last.modelName)}` : '';

    const inlineHtml = [
      `<span>${Math.round(displayTps)} tok/s</span>`,
      `<span class="ag-sep">·</span>`,
      `<span>TTFT ${last.ttft.toFixed(1)}s</span>`,
      `<span class="ag-sep">·</span>`,
      `<span>Ctx ${fmtTok(last.ctx)}/${limitKStr} <span class="${ctxClass}">(${ctxPct}%)</span></span>`,
      `<span class="ag-sep">·</span>`,
      `<span>Out ${fmtTok(last.outTok)}</span>`
    ].join('');

    const turnRowHtml =
      turnSteps > 1
        ? `<div class="ag-tt-row"><span class="ag-tt-lbl">本轮合计 (${turnSteps}步)</span><span class="ag-tt-val">输出 ${fmtNum(turnOut)} (思考 ${fmtNum(turnThink)} + 响应 ${fmtNum(turnResp)}) | 耗时 ${turnDur.toFixed(1)}s</span></div>`
        : '';

    const tooltipHtml = [
      `<div class="ag-tt-hdr">本轮最新调用 (Gen #${last.idx + 1}${modelTagHtml})</div>`,
      `<div class="ag-tt-row"><span class="ag-tt-lbl">生成速度</span><span class="ag-tt-val">${streamTps > 0 && streamTps <= 600 ? `流式 ${streamTps.toFixed(1)} tok/s | ` : ''}端到端 ${e2eTps.toFixed(1)} tok/s</span></div>`,
      `<div class="ag-tt-row"><span class="ag-tt-lbl">响应耗时</span><span class="ag-tt-val">TTFT ${last.ttft.toFixed(2)}s | 流式 ${last.stream.toFixed(2)}s | 总计 ${last.totDur.toFixed(2)}s</span></div>`,
      `<div class="ag-tt-row"><span class="ag-tt-lbl">当前上下文</span><span class="ag-tt-val">${fmtNum(last.ctx)} (新增 ${fmtNum(last.inTok)} + 缓存 ${fmtNum(last.cacheRead)}, ${lastCacheRate}%)</span></div>`,
      `<div class="ag-tt-row"><span class="ag-tt-lbl">本步输出量</span><span class="ag-tt-val">${fmtNum(last.outTok)} (思考链 ${fmtNum(last.thinkTok)} + 正文/工具 ${fmtNum(last.respTok)})</span></div>`,
      turnRowHtml,
      `<div class="ag-tt-hdr ag-tt-sec">当前会话累计 (${userStepsCount} 轮提问 / ${valid.length} 次有效调用)</div>`,
      `<div class="ag-tt-row"><span class="ag-tt-lbl">压缩水位线</span><span class="ag-tt-val">${fmtTok(last.ctx)} / ${limitKStr} (${ctxPct}%) · 距压缩余 ${fmtTok(remainCtx)}</span></div>`,
      `<div class="ag-tt-row"><span class="ag-tt-lbl">累计输入量</span><span class="ag-tt-val">新增 ${fmtTok(totalIn)} + 缓存读取 ${fmtTok(totalCache)} (命中率 ${sessionCacheRate}%)</span></div>`,
      `<div class="ag-tt-row"><span class="ag-tt-lbl">累计输出量</span><span class="ag-tt-val">总计 ${fmtTok(totalOut)} (思考链 ${fmtTok(totalThink)} + 正文/工具 ${fmtTok(totalResp)})</span></div>`
    ];

    const g = getGlobalTokenStats(conversationsDir);
    if (g) {
      tooltipHtml.push(
        `<div class="ag-tt-hdr ag-tt-sec"><span>全域 Token 消耗汇总 (点击行可切换周期)</span><span class="ag-tt-subtag">日 · 周 · 月 · 年 · 总</span></div>`,
        `<div class="ag-tt-grid">`,
        `  <div class="ag-tt-tr ag-tt-th"><span class="ag-tt-c-per">周期</span><span class="ag-tt-c-tok">输入</span><span class="ag-tt-c-tok">输出</span><span class="ag-tt-c-tok">缓存读取</span><span class="ag-tt-c-cnt">调用</span></div>`,
        `  <div class="ag-tt-tr ag-tt-clickable" data-ag-period="today" role="button" tabindex="0"><span class="ag-tt-c-per">今日</span><span class="ag-tt-c-tok">${fmtTok(g.today.inTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.today.outTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.today.cacheRead)}</span><span class="ag-tt-c-cnt">${g.today.calls}</span></div>`,
        `  <div class="ag-tt-tr ag-tt-clickable" data-ag-period="week" role="button" tabindex="0"><span class="ag-tt-c-per">本周</span><span class="ag-tt-c-tok">${fmtTok(g.week.inTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.week.outTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.week.cacheRead)}</span><span class="ag-tt-c-cnt">${g.week.calls}</span></div>`,
        `  <div class="ag-tt-tr ag-tt-clickable" data-ag-period="month" role="button" tabindex="0"><span class="ag-tt-c-per">本月</span><span class="ag-tt-c-tok">${fmtTok(g.month.inTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.month.outTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.month.cacheRead)}</span><span class="ag-tt-c-cnt">${g.month.calls}</span></div>`,
        `  <div class="ag-tt-tr ag-tt-clickable" data-ag-period="year" role="button" tabindex="0"><span class="ag-tt-c-per">今年</span><span class="ag-tt-c-tok">${fmtTok(g.year.inTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.year.outTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.year.cacheRead)}</span><span class="ag-tt-c-cnt">${g.year.calls}</span></div>`,
        `  <div class="ag-tt-tr ag-tt-tr-total ag-tt-clickable" data-ag-period="all" role="button" tabindex="0"><span class="ag-tt-c-per">累积</span><span class="ag-tt-c-tok">${fmtTok(g.all.inTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.all.outTok)}</span><span class="ag-tt-c-tok">${fmtTok(g.all.cacheRead)}</span><span class="ag-tt-c-cnt">${g.all.calls}</span></div>`,
        `</div>`,
        `<div class="ag-tt-note">* 汇总范围：全机大一统 (GUI客户端 + 主CLI agy + 多账号区 .agy-profiles)</div>`,
        `<div class="ag-tt-note">* 实际计费主要取决于「输入+输出」，「缓存读取」享 1~2.5折大幅优惠</div>`
      );
    }

    const payload = {
      cascadeId,
      hasData: true,
      sig,
      inlineHtml,
      tooltipHtml: tooltipHtml.join(''),
      globalStats: g || null,
      lastGen: {
        idx: last.idx,
        inTok: last.inTok,
        outTok: last.outTok,
        cacheRead: last.cacheRead,
        ctx: last.ctx,
        tps: Math.round(displayTps),
        ttft: Number(last.ttft.toFixed(1)),
        totDur: Number(last.totDur.toFixed(1)),
        ctxPct,
        resolvedContextLimit,
        modelName: last.modelName || ''
      },
      turnSummaries,
      recentTurns: valid.slice(-20).map((v) => ({
        idx: v.idx,
        inTok: v.inTok,
        outTok: v.outTok,
        cacheRead: v.cacheRead,
        ctx: v.ctx,
        thinkTok: v.thinkTok,
        respTok: v.respTok,
        ttft: Number(v.ttft.toFixed(2)),
        stream: Number(v.stream.toFixed(2)),
        totDur: Number(v.totDur.toFixed(2)),
        tps: Math.round(v.stream >= 0.25 ? v.outTok / v.stream : (v.totDur > 0 ? v.outTok / v.totDur : 0)),
        modelName: v.modelName || ''
      }))
    };
    setMetricsCache(dbPath, { sig, payload });
    return payload;
  } catch {
    // 若遇 SQLITE_BUSY 等瞬态锁竞争，标记 transientError 使得上层不锁死 lastPushedHash，下一轮自动重试
    return {
      cascadeId,
      transientError: true,
      cachedPayload: cached?.payload || null
    };
  } finally {
    try {
      db?.close();
    } catch {}
  }
}

// ============================================================================
// 5. CDP 目标发现、WebSocket 会话挂载与热更新推送
// ============================================================================
const attachedTargets = new Map();

function readPort(portFile) {
  try {
    const raw = fs.readFileSync(portFile, 'utf8').trim();
    const lines = raw.split(/\r?\n/);
    const port = parseInt(lines[0], 10);
    return Number.isFinite(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

function fetchTargets(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/json/list', timeout: 450 },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            resolve([]);
          }
        });
      }
    );
    req.on('error', () => resolve([]));
    req.on('timeout', () => {
      req.destroy();
      resolve([]);
    });
  });
}

function isAllowedOrigin(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  return activeConfig.allowedOrigins.some((prefix) => urlStr.startsWith(prefix));
}

function applyConfigPatch(rawPayload) {
  if (SAFE_MODE) return { ok: false, error: 'safeMode' };
  let patch;
  try {
    patch = JSON.parse(String(rawPayload || '{}'));
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, error: 'invalid_patch' };
  }

  const cfgPath = path.join(USER_DIR, 'config.json');
  const current = readJsonSafe(cfgPath, {});
  const next = Object.assign({}, current);
  next.modules = Object.assign({}, current.modules && typeof current.modules === 'object' ? current.modules : {});
  next.customFeatures = Object.assign(
    {},
    current.customFeatures && typeof current.customFeatures === 'object' ? current.customFeatures : {}
  );
  next.themeVars = Object.assign({}, current.themeVars && typeof current.themeVars === 'object' ? current.themeVars : {});

  const ALLOWED_PRESETS = new Set(['vintage-deep', 'high-contrast', 'claude-paper', 'warm-paper', 'clean-white', 'default']);
  if (typeof patch.preset === 'string' && ALLOWED_PRESETS.has(patch.preset.trim())) {
    next.preset = patch.preset.trim();
  }
  if (patch.contextLimit === 'auto') {
    next.contextLimit = 'auto';
  } else if (patch.contextLimit !== undefined) {
    const lim = Number(patch.contextLimit);
    if (Number.isFinite(lim) && lim >= 32000 && lim <= 4000000) {
      next.contextLimit = Math.round(lim);
    }
  }
  const ALLOWED_MODULES = ['i18n', 'metrics', 'composerWaxSeal', 'deadlockHealer', 'zoomShortcuts', 'customCss', 'customJs'];
  if (patch.modules && typeof patch.modules === 'object') {
    for (const k of ALLOWED_MODULES) {
      if (typeof patch.modules[k] === 'boolean') next.modules[k] = patch.modules[k];
    }
  }
  const ALLOWED_BOOL_CUSTOM = [
    'turnFootprints',
    'codeCollapse',
    'exportMarkdown',
    'ringQuickActions',
    'outlineNav',
    'settingsDrawer',
    'profileBadge',
    'accountsMonitor'
  ];
  if (patch.customFeatures && typeof patch.customFeatures === 'object') {
    for (const k of ALLOWED_BOOL_CUSTOM) {
      if (typeof patch.customFeatures[k] === 'boolean') next.customFeatures[k] = patch.customFeatures[k];
    }
    if (patch.customFeatures.codeCollapseLines !== undefined) {
      const n = Number(patch.customFeatures.codeCollapseLines);
      if (Number.isFinite(n) && n >= 5 && n <= 300) next.customFeatures.codeCollapseLines = Math.round(n);
    }
    if (patch.customFeatures.codeCollapseHeight !== undefined) {
      const n = Number(patch.customFeatures.codeCollapseHeight);
      if (Number.isFinite(n) && n >= 120 && n <= 2000) next.customFeatures.codeCollapseHeight = Math.round(n);
    }
  }
  if (patch.themeVars && typeof patch.themeVars === 'object') {
    for (const [k, v] of Object.entries(patch.themeVars)) {
      if (!k.startsWith('--ag-')) continue;
      if (v === null || v === '') {
        delete next.themeVars[k];
      } else if (typeof v === 'string' && v.length <= 64 && !/[;{}]/.test(v)) {
        next.themeVars[k] = v.trim();
      }
    }
  }

  try {
    fs.mkdirSync(USER_DIR, { recursive: true });
    const tmpPath = `${cfgPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpPath, cfgPath);
    return { ok: true, config: next };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'write_failed' };
  }
}

function attachTarget(target, endpoint) {
  const wsUrl = target.webSocketDebuggerUrl;
  if (!wsUrl) return Promise.resolve(false);

  return new Promise((resolveAttach) => {
    let settled = false;
    const finishAttach = (ok) => {
      if (!settled) {
        settled = true;
        resolveAttach(ok);
      }
    };
    const attachTimeout = setTimeout(() => finishAttach(false), 2500);

    try {
      const ws = new WebSocket(wsUrl);
      let msgId = 1;
      let activeCascadeId = '';
      let lastPushedHash = '';
      let evalScriptId = null;
      const pendingCallbacks = new Map();

      const send = (method, params = {}) =>
        new Promise((resolve) => {
          if (ws.readyState !== WebSocket.OPEN) return resolve(null);
          const id = msgId++;
          const timer = setTimeout(() => {
            pendingCallbacks.delete(id);
            resolve(null);
          }, 2500);
          pendingCallbacks.set(id, (msg) => {
            clearTimeout(timer);
            resolve(msg);
          });
          ws.send(JSON.stringify({ id, method, params }));
        });

      const buildEndpointScript = () =>
        `window.__ag_profile_channel = ${JSON.stringify(endpoint.channel || 'stable')};\n` + cachedInjectScript;

      const updateNewDocScript = async () => {
        if (evalScriptId) {
          await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: evalScriptId });
          evalScriptId = null;
        }
        if (activeConfig.enabled) {
          const addRes = await send('Page.addScriptToEvaluateOnNewDocument', { source: buildEndpointScript() });
          if (addRes?.result?.identifier) {
            evalScriptId = addRes.result.identifier;
          }
        }
      };

      const inject = async () => {
        const res = await send('Runtime.evaluate', {
          expression: buildEndpointScript(),
          returnByValue: true
        });
        if (res?.error) {
          console.error(`[Daemon] Injection error on ${target.id}:`, res.error.message || res.error);
          return false;
        } else if (res?.result?.exceptionDetails) {
          console.error(
            `[Daemon] Injection failed on ${target.id}: Script Exception:`,
            res.result.exceptionDetails.exception?.description || res.result.exceptionDetails.text
          );
          return false;
        } else {
          console.log(`[Daemon] Injected (${cachedPatchVersion}) into target ${target.id} [${endpoint.channel}]`);
          return true;
        }
      };

      const syncMetricsForSession = async (force = false) => {
        if (!DatabaseSync || !activeConfig.modules.metrics || !activeConfig.enabled) return;

        // 仅在尚未获知 activeCascadeId 或强制重同步时向前端发起 Runtime.evaluate，日常靠 __agRequestMetrics 绑定事件实时驱动
        if (!activeCascadeId || force) {
          const evalRes = await send('Runtime.evaluate', {
            expression: `(function(){
              if (window.__ag_watched_cascade_id) return window.__ag_watched_cascade_id;
              const m = window.location.pathname.match(/\\/c\\/([0-9a-f-]{36})/i);
              if (m) return m[1];
              const el = document.querySelector('[data-testid=conversation-row-sidebar][data-selected=true]');
              return el ? (el.getAttribute('data-cascade-id') || '') : '';
            })()`,
            returnByValue: true
          });
          const detected = evalRes?.result?.result?.value;
          if (detected && /^[0-9a-f-]{36}$/i.test(detected)) {
            activeCascadeId = detected;
          }
        }
        if (!activeCascadeId) return;

        // 先在 Node 本地通过 statSync 检查 .db/.db-wal 签名，未变化则 0 WebSocket 通信直接返回
        const sig = getDbSignature(activeCascadeId, endpoint.conversationsDir) || 'empty';
        const sessionKey = `${activeCascadeId}@${sig}`;
        if (!force && sessionKey === lastPushedHash) return;

        const payload = parseConversationMetrics(activeCascadeId, endpoint.conversationsDir);
        if (!payload || payload.transientError) {
          if (force && payload?.cachedPayload) {
            await send('Runtime.evaluate', {
              expression: `window.__ag_render_metrics && window.__ag_render_metrics(${JSON.stringify(payload.cachedPayload)})`,
              returnByValue: false
            });
          }
          return;
        }

        await send('Runtime.evaluate', {
          expression: `window.__ag_render_metrics && window.__ag_render_metrics(${JSON.stringify(payload)})`,
          returnByValue: false
        });
        lastPushedHash = sessionKey;
      };

      const checkAndInject = async () => {
        try {
          const checkRes = await send('Runtime.evaluate', {
            expression:
              'window.__ag_patch_version === ' +
              JSON.stringify(cachedPatchVersion) +
              ' && (' +
              JSON.stringify(!activeConfig.enabled) +
              ' || (window.__ag_body_ready === true && !!document.getElementById("ag-custom-fonts")))',
            returnByValue: true
          });
          if (checkRes?.result?.result?.value !== true) {
            await inject();
            await syncMetricsForSession(true);
          }
        } catch {}
      };

      let initialAttachDone = false;
      let navDebounceTimer = null;

      ws.addEventListener('open', async () => {
        console.log(`[Daemon] Attached target: ${target.id} (${target.title || 'Untitled'}) [${endpoint.channel}]`);
        await send('Page.enable');
        await send('Runtime.enable');
        await send('Runtime.addBinding', { name: '__agRequestMetrics' });
        await send('Runtime.addBinding', { name: '__agSaveConfig' });
        await updateNewDocScript();
        const ok = await inject();
        await syncMetricsForSession(true);
        initialAttachDone = true;
        clearTimeout(attachTimeout);
        finishAttach(ok);
      });

      ws.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.id && pendingCallbacks.has(msg.id)) {
            const cb = pendingCallbacks.get(msg.id);
            pendingCallbacks.delete(msg.id);
            cb(msg);
            return;
          }
          if (msg.method === 'Runtime.bindingCalled' && msg.params?.name === '__agRequestMetrics') {
            const nextId = String(msg.params.payload || '').trim();
            if (/^[0-9a-f-]{36}$/i.test(nextId)) {
              activeCascadeId = nextId;
              lastPushedHash = '';
              syncMetricsForSession(true);
            }
            return;
          }
          if (msg.method === 'Runtime.bindingCalled' && msg.params?.name === '__agSaveConfig') {
            const saved = applyConfigPatch(msg.params.payload);
            if (saved.ok) {
              console.log(`[Daemon] Config updated from UI (${endpoint.channel})`);
              // 将新配置广播到所有已连接窗口，保证多客户端设置面板/联动 UI 立即回显一致
              for (const [, entry] of attachedTargets.entries()) {
                try {
                  entry.ws.send(JSON.stringify({
                    id: 0,
                    method: 'Runtime.evaluate',
                    params: {
                      expression: `window.__ag_last_effective_config = ${JSON.stringify(saved.config)}; window.__ag_on_config_broadcast && window.__ag_on_config_broadcast(window.__ag_last_effective_config)`,
                      returnByValue: false
                    }
                  }));
                } catch {}
              }
              sync().catch(() => {});
            } else {
              console.warn(`[Daemon] Config update rejected: ${saved.error}`);
            }
            send('Runtime.evaluate', {
              expression: `window.__ag_on_config_saved && window.__ag_on_config_saved(${JSON.stringify(saved)})`,
              returnByValue: false
            }).catch(() => {});
            return;
          }
          if (!initialAttachDone) return;
          if (
            msg.method === 'Page.frameNavigated' ||
            msg.method === 'Page.loadEventFired' ||
            msg.method === 'Page.domContentEventFired'
          ) {
            if (!msg.params?.frame || !msg.params.frame.parentId) {
              if (navDebounceTimer) clearTimeout(navDebounceTimer);
              navDebounceTimer = setTimeout(() => {
                navDebounceTimer = null;
                checkAndInject();
              }, 120);
            }
          }
        } catch {}
      });

      const closeHandler = () => {
        clearTimeout(attachTimeout);
        if (navDebounceTimer) {
          clearTimeout(navDebounceTimer);
          navDebounceTimer = null;
        }
        for (const [, cb] of pendingCallbacks) cb(null);
        pendingCallbacks.clear();
        attachedTargets.delete(target.id);
        finishAttach(false);
      };
      ws.addEventListener('close', closeHandler);
      ws.addEventListener('error', closeHandler);

      attachedTargets.set(target.id, {
        ws,
        send,
        updateNewDocScript,
        inject,
        checkAndInject,
        syncMetricsForSession,
        endpoint,
        setActiveCascade: (cid) => {
          activeCascadeId = cid;
          lastPushedHash = '';
        }
      });
    } catch {
      clearTimeout(attachTimeout);
      finishAttach(false);
    }
  });
}

let isSyncing = false;
let syncTickCount = 0;
let lastZhPatchSig = '';
let isZhPatchRunning = false;
let cachedWorkingPython = undefined;
let zhPatchFailedSig = '';
let zhPatchFailCount = 0;

function resolveWorkingPython3() {
  if (cachedWorkingPython !== undefined) return cachedWorkingPython;
  const candidates = [
    '/opt/homebrew/bin/python3',
    '/Library/Frameworks/Python.framework/Versions/Current/bin/python3',
    '/usr/local/bin/python3',
    'python3'
  ];
  for (const bin of candidates) {
    if (bin.startsWith('/') && !fs.existsSync(bin)) continue;
    try {
      const res = spawnSync(bin, ['-c', 'import sys; sys.exit(0)'], {
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });
      if (res.status === 0) {
        cachedWorkingPython = bin;
        return bin;
      }
    } catch {}
  }
  cachedWorkingPython = null;
  return null;
}

function ensureZhTitlePatchIfPresent() {
  if (SAFE_MODE || process.platform !== 'darwin' || isZhPatchRunning) return;
  const scriptPath = path.join(os.homedir(), '.gemini/antigravity/scripts/antigravity-zh-title-patch.py');
  if (!fs.existsSync(scriptPath)) return;
  const disabledMarkerPath = path.join(os.homedir(), '.gemini/antigravity/scripts/backups/zh-title/DISABLED');
  const lsBins = [
    '/Applications/Antigravity.app/Contents/Resources/bin/language_server',
    '/Applications/Antigravity - Insiders.app/Contents/Resources/bin/language_server'
  ];
  const computeZhSig = () => {
    const scriptSig = getFileMtimeSig(scriptPath);
    const disabledSig = getFileMtimeSig(disabledMarkerPath);
    const binSig = lsBins
      .map((p) => {
        const st = fs.statSync(p, { throwIfNoEntry: false });
        return st ? `${p}:${st.mtimeMs}:${st.size}` : '';
      })
      .join('|');
    return binSig ? `script:${scriptSig}|disabled:${disabledSig}|${binSig}` : '';
  };
  const sig = computeZhSig();
  if (!sig || sig === lastZhPatchSig) return;
  if (sig === zhPatchFailedSig && zhPatchFailCount >= 3) return;

  const pyBin = resolveWorkingPython3();
  if (!pyBin) {
    zhPatchFailedSig = sig;
    zhPatchFailCount = 3;
    console.error('[Daemon] No working python3 interpreter found (Xcode license or PATH issue); skipping zh-title auto-patch.');
    return;
  }

  isZhPatchRunning = true;
  const child = execFile(pyBin, [scriptPath, 'patch', '--auto'], { timeout: 25000 }, (err, stdout, stderr) => {
    isZhPatchRunning = false;
    if (err) {
      if (zhPatchFailedSig !== sig) {
        zhPatchFailedSig = sig;
        zhPatchFailCount = 1;
      } else {
        zhPatchFailCount += 1;
      }
      console.error(
        `[Daemon] zh-title auto-patch failed (${zhPatchFailCount}/3): ${err.message} ${String(stderr || '').trim()}`
      );
      return;
    }
    zhPatchFailedSig = '';
    zhPatchFailCount = 0;
    lastZhPatchSig = computeZhSig();
    if (stdout && stdout.includes('中文标题补丁注入成功')) {
      console.log('[Daemon] Auto-applied zh-title patch:', stdout.trim().split('\n')[0]);
    } else if (stdout && stdout.includes('DISABLED')) {
      console.log('[Daemon] zh-title auto-patch skipped (DISABLED marker present).');
    }
  });
  try {
    child.stdin?.end();
  } catch {}
}

const fallbackBackoffUntil = new Map();

async function sync() {
  if (isSyncing) return;
  isSyncing = true;
  syncTickCount = (syncTickCount + 1) % 6000;
  try {
    if (syncTickCount % 120 === 1) {
      trimLogFile(path.join(os.tmpdir(), 'antigravity-font-daemon.log'));
      trimLogFile(path.join(os.tmpdir(), 'antigravity-font-daemon.err'));
    }
    if (syncTickCount % 12 === 1) ensureZhTitlePatchIfPresent();
    const bundleChanged = rebuildBundleIfNeeded();
    const shouldHeartbeatCheck = bundleChanged || syncTickCount % 6 === 1;

    const activeTargetIds = new Set();
    const attachPromises = [];

    const hasHealthyTargets =
      attachedTargets.size > 0 &&
      Array.from(attachedTargets.values()).every((t) => t.ws && t.ws.readyState === 1);
    const shouldProbeNewTargets = RUN_ONCE || bundleChanged || !hasHealthyTargets || syncTickCount % 3 === 0;

    if (!shouldProbeNewTargets && hasHealthyTargets) {
      for (const [id, entry] of attachedTargets.entries()) {
        activeTargetIds.add(id);
        if (bundleChanged && entry.updateNewDocScript) {
          await entry.updateNewDocScript();
        }
        if (shouldHeartbeatCheck && entry.checkAndInject) await entry.checkAndInject();
        if (entry.syncMetricsForSession) await entry.syncMetricsForSession(bundleChanged);
      }
    } else {
      const probedPorts = new Set();
      const nowMs = Date.now();
      for (const endpoint of activeConfig.endpoints) {
        let port = readPort(endpoint.portFile);
        let targets = [];
        if (port && !probedPorts.has(port)) {
          probedPorts.add(port);
          targets = await fetchTargets(port);
        }
        if (
          targets.length === 0 &&
          endpoint.channelInstalled !== false &&
          endpoint.fallbackPort &&
          !probedPorts.has(endpoint.fallbackPort) &&
          (RUN_ONCE || nowMs >= (fallbackBackoffUntil.get(endpoint.fallbackPort) || 0))
        ) {
          probedPorts.add(endpoint.fallbackPort);
          targets = await fetchTargets(endpoint.fallbackPort);
          if (targets.length === 0) {
            fallbackBackoffUntil.set(endpoint.fallbackPort, nowMs + 10000);
          } else {
            fallbackBackoffUntil.delete(endpoint.fallbackPort);
          }
        }
        if (targets.length === 0) continue;

        const pages = targets.filter(
          (t) =>
            t.type === 'page' &&
            t.webSocketDebuggerUrl &&
            !String(t.url || '').startsWith('devtools://') &&
            isAllowedOrigin(t.url) &&
            !String(t.title || '').includes('Launchpad')
        );

        for (const page of pages) {
          activeTargetIds.add(page.id);
          if (!attachedTargets.has(page.id)) {
            attachPromises.push(attachTarget(page, endpoint));
          } else {
            const entry = attachedTargets.get(page.id);
            if (bundleChanged && entry.updateNewDocScript) {
              await entry.updateNewDocScript();
            }
            if (shouldHeartbeatCheck && entry.checkAndInject) await entry.checkAndInject();
            if (entry.syncMetricsForSession) await entry.syncMetricsForSession(bundleChanged);
          }
        }
      }
    }

    if (attachPromises.length > 0) {
      await Promise.allSettled(attachPromises);
    }

    // 清理已关闭的目标连接
    for (const [id, entry] of attachedTargets.entries()) {
      if (!activeTargetIds.has(id)) {
        try {
          entry.ws.close();
        } catch {}
        attachedTargets.delete(id);
      }
    }
  } finally {
    isSyncing = false;
  }
}

console.log(
  `[Antigravity Daemon] Started (${cachedPatchVersion}) | channel=${activeConfig.channel} | sqlite=${!!DatabaseSync} | safeMode=${SAFE_MODE}`
);

await sync();
if (RUN_ONCE) {
  for (const [, entry] of attachedTargets.entries()) {
    try {
      entry.ws.close();
    } catch {}
  }
  process.exit(0);
} else {
  setInterval(sync, 2500);
}
