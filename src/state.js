/**
 * 状态管理与无感数据继承引擎
 *
 * 自动按时间戳对比以下全部数据源，无感继承旧版《智能轮询 v1.6 ~ v2.7/v2.8》的所有配置：
 * 1. SillyTavern 原生 extensionSettings['st_preset_api_router'] (settings.json，TT酒馆数据转移自动携带)
 * 2. localStorage['ST_PRESET_API_ROUTER_STATE_V280'] 及全部旧版 LEGACY_KEYS (V270 ~ V160)
 * 3. 酒馆助手 (JS-Slash-Runner) 全局变量 st_preset_api_router（兼容已卸载或保留酒馆助手两种情况）
 */

import {
  DEFAULT_INJECT_RULES,
  DEFAULT_JUDGE_SCHEMES,
  DEFAULT_STATE,
  EXT_SETTINGS_KEY,
  LEGACY_KEYS,
  SOURCE_LABELS,
  STORAGE_KEY,
} from './constants.js';
import { getHostWindow, getSTContext } from './context.js';
import { cloneDeep, guessApiGroupByModel } from './utils.js';

/**
 * 规范化任意历史版本状态树，确保所有新字段平滑补齐且不丢失用户旧配置
 * @param {any} raw
 */
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return cloneDeep(DEFAULT_STATE);
  const merged = Object.assign({}, cloneDeep(DEFAULT_STATE), raw);

  if (!['day', 'night', 'follow'].includes(merged.uiTheme)) {
    merged.uiTheme = 'night';
  }
  merged.presetOnlyMode = Boolean(raw.presetOnlyMode);
  merged.floatingBall = Object.assign(
    {},
    cloneDeep(DEFAULT_STATE.floatingBall),
    raw.floatingBall || {},
  );

  if (!Array.isArray(merged.apiGroups)) {
    merged.apiGroups = cloneDeep(DEFAULT_STATE.apiGroups);
  } else {
    merged.apiGroups = Array.from(
      new Set(
        merged.apiGroups
          .map((g) => String(g || '').trim())
          .filter(Boolean),
      ),
    );
  }

  if (!Array.isArray(merged.savedApis) || merged.savedApis.length === 0) {
    merged.savedApis = cloneDeep(DEFAULT_STATE.savedApis);
  } else {
    merged.savedApis = merged.savedApis.map((a, idx) => {
      const autoGrp =
        a.group !== undefined
          ? String(a.group || '').trim()
          : guessApiGroupByModel(a.model, a.name);
      const src = a.source || 'custom';
      const proxyPreset = String(a.proxyPreset || '').trim();
      const reverseProxy = String(a.reverseProxy || '').trim();
      const proxyPassword = String(a.proxyPassword || '');
      const hasProxyConfig = Boolean(a.hasProxyConfig || proxyPreset || reverseProxy);
      return Object.assign(
        {
          id: a.id || `api_${Date.now()}_${idx}`,
          name: a.name || `API 方案 ${idx + 1}`,
          group: autoGrp,
          source: src,
          sourceLabel: a.sourceLabel || SOURCE_LABELS[src] || '自定义 (兼容 OpenAI)',
          model: a.model || '',
          customUrl: a.customUrl || '',
          proxyPreset,
          reverseProxy,
          proxyPassword,
          hasProxyConfig,
          vertexAuthMode: a.vertexAuthMode || 'express',
          vertexRegion: a.vertexRegion || 'us-central1',
          vertexProjectId: a.vertexProjectId || '',
          secretId: a.secretId || '',
          secretLabel: a.secretLabel || '',
          updatedAt: a.updatedAt || '',
        },
        a,
        {
          group: autoGrp,
          proxyPreset,
          reverseProxy,
          proxyPassword,
          hasProxyConfig,
        },
      );
    });
  }

  if (!Array.isArray(merged.profiles) || merged.profiles.length === 0) {
    merged.profiles = cloneDeep(DEFAULT_STATE.profiles);
  } else {
    merged.profiles = merged.profiles.map((p, idx) => ({
      id: p.id || `prof_${Date.now()}_${idx}`,
      name: p.name || `未命名方案 ${idx + 1}`,
      savedApiId:
        p.savedApiId !== undefined
          ? p.savedApiId
          : merged.savedApis[0]
          ? merged.savedApis[0].id
          : '',
      presetName: p.presetName || '',
      entryStateVersionId: p.entryStateVersionId || '',
      entryStateVersionName: p.entryStateVersionName || '',
      description: p.description || '',
    }));
  }

  if (!Array.isArray(merged.queuePlans) || merged.queuePlans.length === 0) {
    merged.queuePlans = [
      {
        id: 'qplan_default',
        name: '默认轮询队列',
        items:
          Array.isArray(merged.queue) && merged.queue.length > 0
            ? cloneDeep(merged.queue)
            : cloneDeep(DEFAULT_STATE.queue),
      },
    ];
    merged.activeQueuePlanId = 'qplan_default';
  } else {
    merged.queuePlans = merged.queuePlans.map((qp, idx) => ({
      id: qp && qp.id ? String(qp.id) : `qplan_${idx}`,
      name: qp && qp.name ? String(qp.name) : `轮询队列 #${idx + 1}`,
      items: Array.isArray(qp && qp.items) ? cloneDeep(qp.items) : [],
    }));
  }

  const activePlan =
    merged.queuePlans.find((qp) => qp.id === merged.activeQueuePlanId) || merged.queuePlans[0];
  merged.activeQueuePlanId = activePlan.id;
  merged.queue = activePlan.items;

  merged.aiRouter = Object.assign(
    {},
    cloneDeep(DEFAULT_STATE.aiRouter),
    cloneDeep(DEFAULT_INJECT_RULES),
    raw.aiRouter || {},
  );

  const ar = merged.aiRouter;
  ar.judgeIntervalTurns = Math.max(1, parseInt(ar.judgeIntervalTurns, 10) || 3);
  ar.minTurnsBeforeSwitch = Math.max(1, parseInt(ar.minTurnsBeforeSwitch, 10) || 1);
  ar.maxTurnsSameProfile = Math.max(0, parseInt(ar.maxTurnsSameProfile, 10) || 0);
  ar.turnsSinceLastJudge = Math.max(0, parseInt(ar.turnsSinceLastJudge, 10) || 0);
  ar.turnsOnCurrentProfile = Math.max(0, parseInt(ar.turnsOnCurrentProfile, 10) || 0);
  ar.perMessageCharLimit = Math.max(200, parseInt(ar.perMessageCharLimit, 10) || 900);
  ar.headSampleRatio = Math.min(80, Math.max(10, parseInt(ar.headSampleRatio, 10) || 36));
  const rawLow = parseInt(ar.dialogueLowThreshold, 10);
  ar.dialogueLowThreshold = Math.min(90, Math.max(0, Number.isNaN(rawLow) ? 15 : rawLow));
  ar.dialogueHighThreshold = Math.min(100, Math.max(10, parseInt(ar.dialogueHighThreshold, 10) || 65));
  ar.dialogueMinChars = Math.max(50, parseInt(ar.dialogueMinChars, 10) || 250);
  ar.repetitionThreshold = Math.min(90, Math.max(5, parseInt(ar.repetitionThreshold, 10) || 18));
  ar.ngramLength = Math.min(10, Math.max(3, parseInt(ar.ngramLength, 10) || 5));
  ar.charCardMaxChars = Math.max(100, parseInt(ar.charCardMaxChars, 10) || 450);
  const rawHist = parseInt(ar.judgeHistoryCount, 10);
  ar.judgeHistoryCount = Math.min(8, Math.max(0, Number.isNaN(rawHist) ? 2 : rawHist));

  ar.readCharCard = ar.readCharCard !== false;
  ar.analyzeTextVitals = ar.analyzeTextVitals !== false;
  ar.stripHtmlTags = ar.stripHtmlTags !== false;
  ar.extractFallbackToClean = ar.extractFallbackToClean !== false;
  ar.injectModelPrior = ar.injectModelPrior !== false;
  ar.injectEntryStateNames = ar.injectEntryStateNames !== false;

  if (ar.textFilterMode !== 'extract' && ar.textFilterMode !== 'strip') {
    ar.textFilterMode = DEFAULT_INJECT_RULES.textFilterMode;
  }
  if (typeof ar.extractContentTags !== 'string') {
    ar.extractContentTags = DEFAULT_INJECT_RULES.extractContentTags;
  }
  if (typeof ar.stripThinkTags !== 'string') {
    ar.stripThinkTags = DEFAULT_INJECT_RULES.stripThinkTags;
  }

  ar.decisionLogs = Array.isArray(ar.decisionLogs) ? ar.decisionLogs.slice(0, 10) : [];
  ar.deletedBuiltInSchemeIds = Array.isArray(ar.deletedBuiltInSchemeIds)
    ? ar.deletedBuiltInSchemeIds.map((id) => String(id))
    : [];

  if (!Array.isArray(ar.judgeSchemes) || ar.judgeSchemes.length === 0) {
    ar.judgeSchemes = cloneDeep(DEFAULT_JUDGE_SCHEMES);
    ar.deletedBuiltInSchemeIds = [];
  } else {
    const builtInMap = {};
    DEFAULT_JUDGE_SCHEMES.forEach((d) => {
      builtInMap[d.id] = d;
    });
    ar.judgeSchemes = ar.judgeSchemes.map((sc, i) => {
      const def = builtInMap[sc.id];
      const preservedPrompt =
        typeof sc.systemPrompt === 'string' && sc.systemPrompt.trim()
          ? sc.systemPrompt
          : (def && def.systemPrompt) || DEFAULT_JUDGE_SCHEMES[0].systemPrompt;
      return Object.assign(
        {
          id: sc.id || `judge_custom_${i}`,
          name: def ? def.name : sc.name || `裁判方案 ${i + 1}`,
          apiUrl: sc.apiUrl !== undefined ? sc.apiUrl : ar.apiUrl || '',
          apiKey: sc.apiKey !== undefined ? sc.apiKey : ar.apiKey || '',
          model: sc.model !== undefined ? sc.model : ar.model || '',
          availableModels: Array.isArray(sc.availableModels) ? cloneDeep(sc.availableModels) : [],
          mode: sc.mode || 'every_n_turns',
          judgeIntervalTurns: sc.judgeIntervalTurns || 3,
          minTurnsBeforeSwitch: sc.minTurnsBeforeSwitch || 1,
          maxTurnsSameProfile: sc.maxTurnsSameProfile || 0,
          temperature: typeof sc.temperature === 'number' ? sc.temperature : 0.2,
          contextMessagesCount: sc.contextMessagesCount || 4,
          perMessageCharLimit: sc.perMessageCharLimit || 900,
          readCharCard: sc.readCharCard !== false,
          analyzeTextVitals: sc.analyzeTextVitals !== false,
          systemPrompt: preservedPrompt,
        },
        sc,
        {
          availableModels: Array.isArray(sc.availableModels) ? cloneDeep(sc.availableModels) : [],
          systemPrompt: preservedPrompt,
        },
      );
    });
    DEFAULT_JUDGE_SCHEMES.forEach((defSc) => {
      if (
        !ar.deletedBuiltInSchemeIds.includes(defSc.id) &&
        !ar.judgeSchemes.some((s) => s.id === defSc.id)
      ) {
        ar.judgeSchemes.push(cloneDeep(defSc));
      }
    });
  }

  const activeSc = ar.judgeSchemes.find((s) => s.id === ar.activeJudgeSchemeId);
  if (activeSc && (!ar.systemPrompt || !String(ar.systemPrompt).trim())) {
    ar.systemPrompt = activeSc.systemPrompt;
  }

  return merged;
}

/**
 * 校验一份状态数据是否为有效的智能轮询配置
 * @param {any} data
 * @returns {boolean}
 */
function isValidStatePayload(data) {
  return Boolean(data && typeof data === 'object' && Array.isArray(data.profiles) && data.profiles.length > 0);
}

/**
 * 收集所有可能包含用户历史配置的数据源（支持原生 settings.json、localStorage 全历史版本、酒馆助手全局变量）
 * @returns {Array<{ source: string, priority: number, updatedAtMs: number, data: any }>}
 */
export function scanAllPersistedDataSources() {
  const win = getHostWindow();
  const ctx = getSTContext();
  /** @type {Array<{ source: string, priority: number, updatedAtMs: number, data: any }>} */
  const candidates = [];

  // 1. SillyTavern 原生 extension_settings (settings.json)
  try {
    const ext = (ctx && ctx.extensionSettings) || win.extension_settings || null;
    if (ext && isValidStatePayload(ext[EXT_SETTINGS_KEY])) {
      candidates.push({
        source: `extension_settings.${EXT_SETTINGS_KEY}`,
        priority: 100,
        updatedAtMs: Number(ext[EXT_SETTINGS_KEY].updatedAtMs) || 0,
        data: ext[EXT_SETTINGS_KEY],
      });
    }
  } catch (_) {}

  // 2. localStorage 主键 (V280) 及所有旧版 LEGACY_KEYS (V270 ~ V160)
  const lsKeys = [STORAGE_KEY, ...LEGACY_KEYS];
  for (let i = 0; i < lsKeys.length; i++) {
    const key = lsKeys[i];
    try {
      const raw = win.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (isValidStatePayload(parsed)) {
        candidates.push({
          source: `localStorage:${key}`,
          priority: 90 - i,
          updatedAtMs: Number(parsed.updatedAtMs) || 0,
          data: parsed,
        });
      }
    } catch (_) {}
  }

  // 3. 酒馆助手 (JS-Slash-Runner / TavernHelper) 全局变量兜底读取
  try {
    const helperSources = [
      () => win.TavernHelper && typeof win.TavernHelper.getVariables === 'function'
        ? win.TavernHelper.getVariables({ type: 'global' })
        : null,
      () => typeof win.getVariables === 'function'
        ? win.getVariables({ type: 'global' })
        : null,
      () => {
        const ext = (ctx && ctx.extensionSettings) || win.extension_settings || null;
        return ext && ext.variables && ext.variables.global ? ext.variables.global : null;
      },
    ];
    for (let i = 0; i < helperSources.length; i++) {
      const gVars = helperSources[i]();
      if (gVars && isValidStatePayload(gVars[EXT_SETTINGS_KEY])) {
        candidates.push({
          source: 'tavern_helper:global_variables',
          priority: 60 - i,
          updatedAtMs: Number(gVars[EXT_SETTINGS_KEY].updatedAtMs) || 0,
          data: gVars[EXT_SETTINGS_KEY],
        });
        break;
      }
    }
  } catch (_) {}

  return candidates;
}

/**
 * 写入 SillyTavern 原生 extensionSettings (settings.json)
 * @param {any} stateObj
 */
export function writeToTavernNativeSettings(stateObj) {
  const win = getHostWindow();
  const ctx = getSTContext();
  const cleanCopy = cloneDeep(stateObj);
  try {
    if (ctx && ctx.extensionSettings && typeof ctx.extensionSettings === 'object') {
      ctx.extensionSettings[EXT_SETTINGS_KEY] = cleanCopy;
      if (typeof ctx.saveSettingsDebounced === 'function') {
        ctx.saveSettingsDebounced();
      }
    }
    if (win.extension_settings && typeof win.extension_settings === 'object') {
      win.extension_settings[EXT_SETTINGS_KEY] = cleanCopy;
    }
  } catch (_) {}
}

/**
 * 选择最新最完整的一份持久化状态
 */
function loadInitialStateWithMigration() {
  const candidates = scanAllPersistedDataSources();
  if (candidates.length === 0) {
    const fresh = cloneDeep(DEFAULT_STATE);
    fresh.pollingEnabled = false;
    return {
      state: fresh,
      migrationInfo: {
        inherited: false,
        source: 'fresh',
        discoveredCount: 0,
        summary: '全新配置（未检测到旧版数据）',
      },
    };
  }

  candidates.sort((a, b) => {
    if (b.updatedAtMs !== a.updatedAtMs) return b.updatedAtMs - a.updatedAtMs;
    return b.priority - a.priority;
  });

  const best = candidates[0];
  const normalized = normalizeState(best.data);
  const isLegacyMigration = best.source !== `extension_settings.${EXT_SETTINGS_KEY}` && best.source !== `localStorage:${STORAGE_KEY}`;
  if (isLegacyMigration && !best.data.pollingEnabled) {
    normalized.pollingEnabled = false;
  }

  const summary = `已无感继承来自 ${best.source} 的数据（${normalized.savedApis.length} 个 API · ${normalized.profiles.length} 个方案 · ${normalized.queuePlans.length} 套队列）`;
  return {
    state: normalized,
    migrationInfo: {
      inherited: true,
      source: best.source,
      discoveredCount: candidates.length,
      summary,
    },
  };
}

// ============================================================================
// 单例运行时 Store
// ============================================================================
const initial = loadInitialStateWithMigration();

let currentState = initial.state;
let stateRev = 1;
let localSaveTimer = null;
let migrationInfo = initial.migrationInfo;

/** @type {Set<() => void>} */
const changeListeners = new Set();

export const uiState = {
  isOpen: false,
  activeTab: 'queue', // 'queue' | 'profiles' | 'api_lib' | 'ai_router' | 'rules'
  activeApiGroup: '__ALL__',
  editingProfileId: currentState.profiles[0] ? currentState.profiles[0].id : '',
  queueSortMode: false,
  inlinePromptMode: '',
  inlinePromptTargetId: '',
  inlinePromptValue: '',
  inlinePromptGroupValue: '',
  inlinePromptProxyPreset: '',
  inlinePromptProxyUrl: '',
  isRoutingBusy: false,
  isPullingJudgeModels: false,
  syncStatusText: migrationInfo.inherited
    ? `✅ ${migrationInfo.summary} · 已关联原生 settings.json`
    : '已自动关联酒馆原生设置 (settings.json)，TT酒馆数据转移时自动同步',
  statusBannerText: '就绪 · 单击悬浮球开关面板，双击悬浮球启停轮询',
};

export const fingerprints = {
  headerStatus: '',
  floatingBall: '',
  queueTab: '',
  profilesTab: '',
  apiLibTab: '',
  aiRouterTab: '',
  rulesTab: '',
};

export function getState() {
  return currentState;
}

export function getStateRev() {
  return stateRev;
}

export function bumpStateRev() {
  stateRev++;
  return stateRev;
}

export function getMigrationInfo() {
  return migrationInfo;
}

export function resetAllFingerprints() {
  fingerprints.headerStatus = '';
  fingerprints.floatingBall = '';
  fingerprints.queueTab = '';
  fingerprints.profilesTab = '';
  fingerprints.apiLibTab = '';
  fingerprints.aiRouterTab = '';
  fingerprints.rulesTab = '';
}

/**
 * 订阅状态变更（用于同步头部状态、悬浮球、扩展抽屉面板等）
 * @param {() => void} fn
 * @returns {() => void}
 */
export function onStateChange(fn) {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

function notifyListeners() {
  changeListeners.forEach((fn) => {
    try {
      fn();
    } catch (_) {}
  });
}

export function syncActiveQueuePlanItems() {
  const plan =
    currentState.queuePlans.find((qp) => qp.id === currentState.activeQueuePlanId) ||
    currentState.queuePlans[0];
  if (plan) {
    currentState.activeQueuePlanId = plan.id;
    if (!Array.isArray(plan.items)) {
      plan.items = [];
    }
    const ownedByOtherPlan = currentState.queuePlans.some(
      (qp) => qp.id !== plan.id && qp.items === currentState.queue,
    );
    if (ownedByOtherPlan || !Array.isArray(currentState.queue)) {
      currentState.queue = plan.items;
    } else {
      plan.items = currentState.queue;
    }
  }
  return plan;
}

/**
 * 安全切换当前激活的轮询队列：
 * 先保留旧队列的 items，再把 currentState.queue 指向目标队列自己独立的 items 数组，
 * 避免切换/新建/另存/删除队列时把旧队列覆盖到目标队列或共享同一数组引用。
 */
export function switchActiveQueuePlan(targetPlanId) {
  const prevPlan = currentState.queuePlans.find(
    (qp) => qp.id === currentState.activeQueuePlanId,
  );
  if (prevPlan && Array.isArray(currentState.queue)) {
    const ownedByOther = currentState.queuePlans.some(
      (qp) => qp.id !== prevPlan.id && qp.items === currentState.queue,
    );
    if (!ownedByOther) {
      prevPlan.items = currentState.queue;
    }
  }

  const nextPlan =
    currentState.queuePlans.find((qp) => qp.id === targetPlanId) ||
    currentState.queuePlans[0];
  if (nextPlan) {
    if (!Array.isArray(nextPlan.items)) {
      nextPlan.items = [];
    }
    if (prevPlan && prevPlan.id !== nextPlan.id && nextPlan.items === prevPlan.items) {
      nextPlan.items = cloneDeep(nextPlan.items);
    }
    currentState.activeQueuePlanId = nextPlan.id;
    currentState.queue = nextPlan.items;
  }
  return nextPlan;
}

export function getSavedApiById(id) {
  if (!id) return null;
  return currentState.savedApis.find((a) => a.id === id) || null;
}

export function getProfileById(id) {
  if (!id) return null;
  return currentState.profiles.find((p) => p.id === id) || null;
}

export function replaceState(newRawState) {
  currentState = normalizeState(newRawState);
  uiState.editingProfileId = currentState.profiles[0] ? currentState.profiles[0].id : '';
  resetAllFingerprints();
  saveState();
}

export function flushLocalSaveNow() {
  if (localSaveTimer) {
    clearTimeout(localSaveTimer);
    localSaveTimer = null;
  }
  try {
    const win = getHostWindow();
    syncActiveQueuePlanItems();
    currentState.updatedAtMs = Date.now();
    win.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentState));
    writeToTavernNativeSettings(currentState);
  } catch (_) {}
}

export function saveState() {
  stateRev++;
  syncActiveQueuePlanItems();
  notifyListeners();
  if (localSaveTimer) clearTimeout(localSaveTimer);
  localSaveTimer = setTimeout(flushLocalSaveNow, 150);
}

export function cancelPendingSaveTimer() {
  if (localSaveTimer) {
    clearTimeout(localSaveTimer);
    localSaveTimer = null;
  }
}

/**
 * 在酒馆 APP_READY 后再次检测 settings.json 与所有旧源：
 * - 若 settings.json 更新（例如刚在 TauriTavern 完成数据转移），自动覆盖并同步到 localStorage
 * - 若本地旧脚本数据更新，则自动回写到 settings.json 完成无感迁移
 */
export function hydrateFromTavernSettingsAfterReady() {
  try {
    const win = getHostWindow();
    const candidates = scanAllPersistedDataSources();
    if (candidates.length === 0) return false;

    candidates.sort((a, b) => {
      if (b.updatedAtMs !== a.updatedAtMs) return b.updatedAtMs - a.updatedAtMs;
      return b.priority - a.priority;
    });

    const best = candidates[0];
    const curTime = Number(currentState.updatedAtMs) || 0;

    if (best.updatedAtMs > curTime || (curTime === 0 && best.data !== currentState)) {
      const keepPollingOff = !currentState.pollingEnabled;
      currentState = normalizeState(best.data);
      if (keepPollingOff) currentState.pollingEnabled = false;
      uiState.editingProfileId = currentState.profiles[0] ? currentState.profiles[0].id : '';

      migrationInfo = {
        inherited: true,
        source: best.source,
        discoveredCount: candidates.length,
        summary: `已无感继承来自 ${best.source} 的数据（${currentState.savedApis.length} 个 API · ${currentState.profiles.length} 个方案 · ${currentState.queuePlans.length} 套队列）`,
      };
      uiState.syncStatusText = `✅ ${migrationInfo.summary} · 已关联原生 settings.json`;

      win.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentState));
      writeToTavernNativeSettings(currentState);
      stateRev++;
      resetAllFingerprints();
      notifyListeners();
      return true;
    }

    // 本地已有最新数据时，确保 settings.json 也已同步写入
    const ctx = getSTContext();
    const ext = (ctx && ctx.extensionSettings) || win.extension_settings || null;
    const nativeTime =
      ext && ext[EXT_SETTINGS_KEY] ? Number(ext[EXT_SETTINGS_KEY].updatedAtMs) || 0 : 0;
    if (curTime > nativeTime) {
      writeToTavernNativeSettings(currentState);
    }
  } catch (_) {}
  return false;
}
