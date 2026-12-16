/**
 * 主浮动控制面板挂载、顶部状态同步、事件委托与长按/手柄拖拽排序
 */

import { pullExternalModelsForJudge } from '../ai-router.js';
import {
  DEFAULT_INJECT_RULES,
  DEFAULT_JUDGE_SCHEMES,
  DEFAULT_STATE,
  VERSION,
} from '../constants.js';
import { getHostDocument, getHostWindow } from '../context.js';
import {
  applyProfileToTavern,
  stepToNextQueueNode,
  togglePollingDirect,
  triggerAiJudge,
} from '../polling.js';
import { getCurrentActivePresetNameFromDOM } from '../presets.js';
import { refreshTavernSecretState } from '../secrets.js';
import {
  bumpStateRev,
  fingerprints,
  flushLocalSaveNow,
  getProfileById,
  getSavedApiById,
  getState,
  replaceState,
  saveState,
  switchActiveQueuePlan,
  syncActiveQueuePlanItems,
  uiState,
} from '../state.js';
import {
  applySavedApiConfigToTavern,
  normalizeProxyPresetName,
  readCurrentTavernApiSnapshot,
} from '../tavern-api.js';
import { cloneDeep, formatShortUrlHost, guessApiGroupByModel } from '../utils.js';
import { syncFloatingBallInPlace } from './floating-ball.js';
import {
  renderAiRouterTab,
  renderApiLibTab,
  renderProfilesTab,
  renderQueueTab,
  renderRulesAndBackupTab,
} from './tabs.js';
import { applyPanelThemeAttr } from './theme.js';

/** @type {Array<() => void>} */
const panelCleanupFns = [];

function applyJudgeSchemeToRouter(aiRouter, scheme) {
  if (!aiRouter || !scheme) return;
  aiRouter.activeJudgeSchemeId = scheme.id;
  aiRouter.apiUrl = scheme.apiUrl !== undefined ? scheme.apiUrl : '';
  aiRouter.apiKey = scheme.apiKey !== undefined ? scheme.apiKey : '';
  aiRouter.model = scheme.model !== undefined ? scheme.model : '';
  aiRouter.availableModels = Array.isArray(scheme.availableModels)
    ? cloneDeep(scheme.availableModels)
    : [];
  aiRouter.systemPrompt = scheme.systemPrompt !== undefined ? scheme.systemPrompt : '';
  aiRouter.temperature =
    typeof scheme.temperature === 'number' && !Number.isNaN(scheme.temperature)
      ? scheme.temperature
      : 0.15;
  aiRouter.contextMessagesCount = scheme.contextMessagesCount || 4;
  if (scheme.perMessageCharLimit) aiRouter.perMessageCharLimit = scheme.perMessageCharLimit;
  if (scheme.mode) aiRouter.mode = scheme.mode;
  if (scheme.judgeIntervalTurns) aiRouter.judgeIntervalTurns = scheme.judgeIntervalTurns;
  if (scheme.minTurnsBeforeSwitch) aiRouter.minTurnsBeforeSwitch = scheme.minTurnsBeforeSwitch;
  if (scheme.maxTurnsSameProfile !== undefined) {
    aiRouter.maxTurnsSameProfile = scheme.maxTurnsSameProfile;
  }
  if (scheme.readCharCard !== undefined) aiRouter.readCharCard = Boolean(scheme.readCharCard);
  if (scheme.analyzeTextVitals !== undefined) {
    aiRouter.analyzeTextVitals = Boolean(scheme.analyzeTextVitals);
  }
}

function syncRouterToActiveJudgeScheme(aiRouter) {
  if (!aiRouter || !Array.isArray(aiRouter.judgeSchemes)) return;
  const activeSc = aiRouter.judgeSchemes.find((s) => s.id === aiRouter.activeJudgeSchemeId);
  if (!activeSc) return;
  activeSc.apiUrl = aiRouter.apiUrl || '';
  activeSc.apiKey = aiRouter.apiKey || '';
  activeSc.model = aiRouter.model || '';
  activeSc.availableModels = Array.isArray(aiRouter.availableModels)
    ? cloneDeep(aiRouter.availableModels)
    : [];
  activeSc.systemPrompt = aiRouter.systemPrompt || '';
  activeSc.temperature = aiRouter.temperature;
  activeSc.contextMessagesCount = aiRouter.contextMessagesCount;
  activeSc.perMessageCharLimit = aiRouter.perMessageCharLimit;
  activeSc.mode = aiRouter.mode;
  activeSc.judgeIntervalTurns = aiRouter.judgeIntervalTurns;
  activeSc.minTurnsBeforeSwitch = aiRouter.minTurnsBeforeSwitch;
  activeSc.maxTurnsSameProfile = aiRouter.maxTurnsSameProfile;
  activeSc.readCharCard = aiRouter.readCharCard;
  activeSc.analyzeTextVitals = aiRouter.analyzeTextVitals;
}

/**
 * 将当前面板 DOM 中尚未触发 change 的输入框内容立即同步到 state，
 * 防止用户改完输入框直接点保存/测试/切页导致改动丢失。
 * @param {HTMLElement | null} bodyEl
 * @returns {boolean} 是否有字段值发生变更
 */
function flushVisibleInputsToState(bodyEl) {
  if (!bodyEl) return false;
  const st = getState();
  let changed = false;

  // 1. 轮询方案表单
  const profInputs = bodyEl.querySelectorAll('[data-prof-field]');
  if (profInputs.length > 0) {
    const prof = getProfileById(uiState.editingProfileId);
    if (prof) {
      profInputs.forEach((node) => {
        const el = /** @type {HTMLInputElement & HTMLSelectElement} */ (node);
        const field = el.getAttribute('data-prof-field');
        if (!field || el.disabled) return;
        const nextVal = el.value;
        if (prof[field] !== nextVal) {
          prof[field] = nextVal;
          changed = true;
          if (field === 'presetName') {
            prof.entryStateVersionId = '';
            prof.entryStateVersionName = '';
          } else if (field === 'entryStateVersionId') {
            const selOpt = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
            prof.entryStateVersionName = selOpt ? selOpt.getAttribute('data-ver-name') || '' : '';
          }
        }
      });
    }
  }

  // 2. AI 裁判表单（注意 data-ai-field="model" 同时存在于下拉框与手填输入框，以手填输入框优先）
  const aiInputs = bodyEl.querySelectorAll('[data-ai-field]');
  if (aiInputs.length > 0) {
    let modelTextVal = null;
    let modelSelectVal = null;
    aiInputs.forEach((node) => {
      const el = /** @type {HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement} */ (node);
      const field = el.getAttribute('data-ai-field');
      if (!field || el.disabled) return;
      if (field === 'model') {
        if (el.tagName === 'INPUT') {
          modelTextVal = el.value.trim();
        } else if (el.tagName === 'SELECT') {
          modelSelectVal = el.value.trim();
        }
        return;
      }
      let nextVal;
      if (el.type === 'checkbox') {
        nextVal = Boolean(el.checked);
      } else if (el.type === 'number') {
        const parsed = parseFloat(el.value);
        nextVal = Number.isNaN(parsed) ? 0 : parsed;
      } else {
        nextVal = el.value;
      }
      if (st.aiRouter[field] !== nextVal) {
        st.aiRouter[field] = nextVal;
        changed = true;
      }
    });
    const resolvedModel = modelTextVal !== null ? modelTextVal : modelSelectVal;
    if (resolvedModel !== null && st.aiRouter.model !== resolvedModel) {
      st.aiRouter.model = resolvedModel;
      changed = true;
    }
    if (changed) {
      syncRouterToActiveJudgeScheme(st.aiRouter);
    }
  }

  // 3. 悬浮球设置
  const fbInputs = bodyEl.querySelectorAll('[data-fb-field]');
  if (fbInputs.length > 0) {
    let fbChanged = false;
    fbInputs.forEach((node) => {
      const el = /** @type {HTMLInputElement} */ (node);
      const field = el.getAttribute('data-fb-field');
      if (!field || el.disabled) return;
      let nextVal;
      if (el.type === 'checkbox') {
        nextVal = Boolean(el.checked);
      } else if (el.type === 'range' || el.type === 'number') {
        const parsed = parseFloat(el.value);
        nextVal = Number.isNaN(parsed) ? st.floatingBall[field] : parsed;
      } else {
        nextVal = el.value.trim();
      }
      if (st.floatingBall[field] !== nextVal) {
        st.floatingBall[field] = nextVal;
        fbChanged = true;
        changed = true;
      }
    });
    if (fbChanged) {
      fingerprints.floatingBall = '';
    }
  }

  // 4. 队列节点轮数输入框
  bodyEl.querySelectorAll('[data-action="change-node-repeat"]').forEach((node) => {
    const el = /** @type {HTMLInputElement} */ (node);
    const idx = parseInt(el.getAttribute('data-idx') || '', 10);
    if (Number.isNaN(idx) || !st.queue[idx]) return;
    const nextRepeat = Math.max(1, parseInt(el.value, 10) || 1);
    if (st.queue[idx].repeatCount !== nextRepeat) {
      st.queue[idx].repeatCount = nextRepeat;
      changed = true;
    }
  });

  // 5. 关键词直达规则
  bodyEl.querySelectorAll('[data-action="edit-kw-pattern"]').forEach((node) => {
    const el = /** @type {HTMLInputElement} */ (node);
    const idx = parseInt(el.getAttribute('data-idx') || '', 10);
    if (Number.isNaN(idx) || !st.keywordRules[idx]) return;
    if (st.keywordRules[idx].pattern !== el.value) {
      st.keywordRules[idx].pattern = el.value;
      changed = true;
    }
  });
  bodyEl.querySelectorAll('[data-action="edit-kw-target"]').forEach((node) => {
    const el = /** @type {HTMLSelectElement} */ (node);
    const idx = parseInt(el.getAttribute('data-idx') || '', 10);
    if (Number.isNaN(idx) || !st.keywordRules[idx]) return;
    if (st.keywordRules[idx].targetProfileId !== el.value) {
      st.keywordRules[idx].targetProfileId = el.value;
      changed = true;
    }
  });
  bodyEl.querySelectorAll('[data-action="toggle-kw-rule"]').forEach((node) => {
    const el = /** @type {HTMLInputElement} */ (node);
    const idx = parseInt(el.getAttribute('data-idx') || '', 10);
    if (Number.isNaN(idx) || !st.keywordRules[idx]) return;
    if (st.keywordRules[idx].enabled !== Boolean(el.checked)) {
      st.keywordRules[idx].enabled = Boolean(el.checked);
      changed = true;
    }
  });

  return changed;
}

export function syncHeaderAndBadgesInPlace() {
  const doc = getHostDocument();
  const state = getState();
  syncActiveQueuePlanItems();
  const activeNode = state.queue[state.currentQueueIndex];
  const activeProf = activeNode ? getProfileById(activeNode.profileId) : null;
  const fp = [
    state.uiTheme,
    state.pollingEnabled,
    state.activeQueuePlanId,
    state.currentQueueIndex,
    state.currentStepInNode,
    activeProf ? activeProf.name : '无',
    uiState.statusBannerText,
    uiState.isRoutingBusy,
  ].join('|');
  if (fingerprints.headerStatus === fp) return;
  fingerprints.headerStatus = fp;

  applyPanelThemeAttr();

  const themeSel = /** @type {HTMLSelectElement | null} */ (doc.getElementById('st-pr-theme-selector'));
  if (themeSel && themeSel.value !== state.uiTheme) {
    themeSel.value = state.uiTheme || 'night';
  }

  const toggleBtn = doc.getElementById('st-pr-toggle-polling-btn');
  if (toggleBtn) {
    toggleBtn.textContent = state.pollingEnabled ? '⏸ 暂停' : '▶️ 启动';
    toggleBtn.className = `st-pr-btn st-pr-btn-sm ${state.pollingEnabled ? 'st-pr-btn-danger' : 'st-pr-btn-primary'}`;
  }

  const bannerEl = doc.getElementById('st-pr-status-banner-text');
  if (bannerEl) bannerEl.textContent = uiState.statusBannerText;

  const pointerEl = doc.getElementById('st-pr-status-pointer');
  if (pointerEl) {
    pointerEl.textContent =
      activeNode && activeProf
        ? `${activeProf.name} (${state.currentStepInNode + 1}/${Math.max(1, activeNode.repeatCount)})`
        : '未激活';
  }
}

export function renderActiveTabIfNeeded() {
  const doc = getHostDocument();
  syncHeaderAndBadgesInPlace();
  syncFloatingBallInPlace();
  if (!uiState.isOpen) return;
  const bodyEl = doc.getElementById('st-pr-panel-body');
  if (!bodyEl) return;

  const tabBtns = doc.querySelectorAll('#st-pr-floating-panel .st-pr-tab-btn');
  tabBtns.forEach((btn) => {
    btn.classList.toggle('st-pr-active', btn.getAttribute('data-tab-target') === uiState.activeTab);
  });

  if (uiState.activeTab === 'queue') {
    renderQueueTab(bodyEl);
  } else if (uiState.activeTab === 'profiles') {
    renderProfilesTab(bodyEl);
  } else if (uiState.activeTab === 'api_lib') {
    renderApiLibTab(bodyEl);
  } else if (uiState.activeTab === 'ai_router') {
    renderAiRouterTab(bodyEl);
  } else if (uiState.activeTab === 'rules') {
    renderRulesAndBackupTab(bodyEl);
  }
}

export function togglePanel(forceOpen) {
  const doc = getHostDocument();
  uiState.isOpen = typeof forceOpen === 'boolean' ? forceOpen : !uiState.isOpen;
  const panel = doc.getElementById('st-pr-floating-panel');
  if (panel) {
    panel.classList.toggle('st-pr-open', uiState.isOpen);
    if (uiState.isOpen) {
      applyPanelThemeAttr();
      refreshTavernSecretState().then(() => {
        bumpStateRev();
        renderActiveTabIfNeeded();
      });
      bumpStateRev();
      renderActiveTabIfNeeded();
    }
  }
}

async function handleConfirmInlinePrompt() {
  const doc = getHostDocument();
  const state = getState();
  const inputEl = /** @type {HTMLInputElement | null} */ (doc.getElementById('st-pr-inline-prompt-input'));
  const grpEl = /** @type {HTMLSelectElement | null} */ (doc.getElementById('st-pr-inline-prompt-group'));
  const proxyPresetEl = /** @type {HTMLSelectElement | null} */ (
    doc.getElementById('st-pr-inline-prompt-proxy-preset')
  );
  const proxyUrlEl = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('st-pr-inline-prompt-proxy-url')
  );
  const val = (inputEl ? inputEl.value : uiState.inlinePromptValue || '').trim();
  const grpVal = grpEl ? grpEl.value.trim() : uiState.inlinePromptGroupValue || '';
  const chosenProxyPreset = proxyPresetEl
    ? proxyPresetEl.value.trim()
    : uiState.inlinePromptProxyPreset || '';
  const chosenProxyUrl = proxyUrlEl
    ? proxyUrlEl.value.trim()
    : uiState.inlinePromptProxyUrl || '';
  if (!val) return;

  if (uiState.inlinePromptMode === 'save_current_api') {
    await refreshTavernSecretState();
    const snap = readCurrentTavernApiSnapshot();
    const isCustom = snap.source === 'custom';
    const finalProxyPreset = isCustom
      ? ''
      : normalizeProxyPresetName(proxyPresetEl ? chosenProxyPreset : snap.proxyPreset);
    const finalReverseProxy = isCustom
      ? ''
      : chosenProxyUrl !== undefined
        ? chosenProxyUrl
        : snap.reverseProxy;
    const finalCustomUrl = isCustom ? chosenProxyUrl || snap.customUrl : finalReverseProxy;

    const newApi = {
      id: `api_${Date.now()}`,
      name: val,
      group: grpVal,
      source: snap.source,
      sourceLabel: snap.sourceLabel,
      model: snap.model,
      customUrl: finalCustomUrl,
      proxyPreset: finalProxyPreset,
      reverseProxy: finalReverseProxy,
      proxyPassword: isCustom ? '' : snap.proxyPassword || '',
      hasProxyConfig: true,
      vertexAuthMode: snap.vertexAuthMode,
      vertexRegion: snap.vertexRegion,
      vertexProjectId: snap.vertexProjectId,
      secretId: snap.secretId,
      secretLabel: snap.secretLabel,
      updatedAt: new Date().toLocaleTimeString(),
    };
    state.savedApis.unshift(newApi);
    const proxyNote = isCustom
      ? finalCustomUrl
        ? ` · 🌐${formatShortUrlHost(finalCustomUrl)}`
        : ''
      : finalProxyPreset
        ? ` · 🔀${finalProxyPreset}`
        : finalReverseProxy
          ? ` · 🔀${formatShortUrlHost(finalReverseProxy)}`
          : '';
    uiState.statusBannerText = `💾 已保存至 API 库：「${val}」${proxyNote}${snap.secretLabel ? ` (🔑${snap.secretLabel})` : ''}`;
  } else if (uiState.inlinePromptMode === 'rename_saved_api') {
    const targetApi = getSavedApiById(uiState.inlinePromptTargetId);
    if (targetApi) {
      targetApi.name = val;
      targetApi.group = grpVal;
      const isCustom = targetApi.source === 'custom';
      if (isCustom) {
        targetApi.proxyPreset = '';
        targetApi.reverseProxy = '';
        targetApi.proxyPassword = '';
        targetApi.customUrl = chosenProxyUrl;
      } else {
        targetApi.proxyPreset = normalizeProxyPresetName(chosenProxyPreset);
        targetApi.reverseProxy = chosenProxyUrl;
        targetApi.customUrl = chosenProxyUrl;
      }
      targetApi.hasProxyConfig = true;
      const proxyNote = isCustom
        ? chosenProxyUrl
          ? ` · 🌐${formatShortUrlHost(chosenProxyUrl)}`
          : ''
        : targetApi.proxyPreset
          ? ` · 🔀${targetApi.proxyPreset}`
          : chosenProxyUrl
            ? ` · 🔀${formatShortUrlHost(chosenProxyUrl)}`
            : '';
      uiState.statusBannerText = `✏️ 已更新 API 方案：「${val}」${proxyNote}${grpVal ? ` [${grpVal}]` : ''}`;
    }
  } else if (uiState.inlinePromptMode === 'add_api_group') {
    if (!state.apiGroups.includes(val)) {
      state.apiGroups.push(val);
    }
    uiState.activeApiGroup = val;
    uiState.statusBannerText = `📁 已新增 API 分组：「${val}」`;
  } else if (uiState.inlinePromptMode === 'save_as_profile') {
    const srcProf = getProfileById(uiState.editingProfileId);
    if (srcProf) {
      const cloned = cloneDeep(srcProf);
      cloned.id = `prof_${Date.now()}`;
      cloned.name = val;
      state.profiles.push(cloned);
      uiState.editingProfileId = cloned.id;
      uiState.statusBannerText = `📑 已另存轮询方案：「${val}」`;
    }
  } else if (uiState.inlinePromptMode === 'new_queue_plan') {
    const defaultProfId = state.profiles[0] ? state.profiles[0].id : '';
    const newPlan = {
      id: `qplan_${Date.now()}`,
      name: val,
      items: defaultProfId
        ? [{ id: `q_${Date.now()}`, profileId: defaultProfId, repeatCount: 2, enabled: true }]
        : [],
    };
    state.queuePlans.push(newPlan);
    switchActiveQueuePlan(newPlan.id);
    state.currentQueueIndex = 0;
    state.currentStepInNode = 0;
    uiState.statusBannerText = `📋 已新建队列：「${val}」`;
  } else if (uiState.inlinePromptMode === 'save_as_queue_plan') {
    const currentPlan = syncActiveQueuePlanItems();
    const clonedItems = cloneDeep(currentPlan.items || []).map((it, idx) => {
      it.id = `q_${Date.now()}_${idx}`;
      return it;
    });
    const newPlan = {
      id: `qplan_${Date.now()}`,
      name: val,
      items: clonedItems,
    };
    state.queuePlans.push(newPlan);
    switchActiveQueuePlan(newPlan.id);
    state.currentQueueIndex = 0;
    state.currentStepInNode = 0;
    uiState.statusBannerText = `📑 已另存队列：「${val}」`;
  } else if (uiState.inlinePromptMode === 'rename_queue_plan') {
    const currentPlan = syncActiveQueuePlanItems();
    if (currentPlan) {
      currentPlan.name = val;
      uiState.statusBannerText = `✏️ 队列已改名为：「${val}」`;
    }
  } else if (uiState.inlinePromptMode === 'save_as_judge_scheme') {
    const cfg = state.aiRouter;
    const newScheme = {
      id: `judge_${Date.now()}`,
      name: val,
      apiUrl: cfg.apiUrl || '',
      apiKey: cfg.apiKey || '',
      model: cfg.model || '',
      availableModels: cloneDeep(cfg.availableModels || []),
      mode: cfg.mode || 'every_n_turns',
      judgeIntervalTurns: cfg.judgeIntervalTurns || 3,
      minTurnsBeforeSwitch: cfg.minTurnsBeforeSwitch || 1,
      maxTurnsSameProfile: cfg.maxTurnsSameProfile || 0,
      temperature: cfg.temperature,
      contextMessagesCount: cfg.contextMessagesCount || 4,
      perMessageCharLimit: cfg.perMessageCharLimit || 900,
      readCharCard: cfg.readCharCard !== false,
      analyzeTextVitals: cfg.analyzeTextVitals !== false,
      systemPrompt: cfg.systemPrompt || '',
    };
    cfg.judgeSchemes.push(newScheme);
    cfg.activeJudgeSchemeId = newScheme.id;
    uiState.statusBannerText = `⚖️ 已保存外置裁判方案：「${val}」`;
  } else if (uiState.inlinePromptMode === 'rename_judge_scheme') {
    const cfg = state.aiRouter;
    const sc = (cfg.judgeSchemes || []).find((s) => s.id === cfg.activeJudgeSchemeId);
    if (sc) {
      sc.name = val;
      uiState.statusBannerText = `✏️ 裁判方案已改名为：「${val}」`;
    }
  }

  uiState.inlinePromptMode = '';
  uiState.inlinePromptTargetId = '';
  uiState.inlinePromptValue = '';
  uiState.inlinePromptGroupValue = '';
  uiState.inlinePromptProxyPreset = '';
  uiState.inlinePromptProxyUrl = '';
  saveState();
  renderActiveTabIfNeeded();
}

export function mountPanelDOM() {
  const doc = getHostDocument();
  const win = getHostWindow();
  let panel = doc.getElementById('st-pr-floating-panel');
  if (panel) return panel;

  const state = getState();
  panel = doc.createElement('div');
  panel.id = 'st-pr-floating-panel';
  panel.setAttribute('data-theme', state.uiTheme || 'night');
  panel.innerHTML = `
    <div class="st-pr-header" id="st-pr-drag-handle">
      <div class="st-pr-title-wrap">
        <span class="st-pr-title">智能轮询</span>
        <span class="st-pr-ver">v${VERSION}</span>
      </div>
      <div class="st-pr-header-actions">
        <select id="st-pr-theme-selector" class="st-pr-select st-pr-select-sm">
          <option value="day" ${state.uiTheme === 'day' ? 'selected' : ''}>☀️ 日间</option>
          <option value="night" ${state.uiTheme === 'night' ? 'selected' : ''}>🌙 夜间</option>
          <option value="follow" ${state.uiTheme === 'follow' ? 'selected' : ''}>🎨 跟随主题</option>
        </select>
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" id="st-pr-toggle-polling-btn">▶️ 启动</button>
        <button class="st-pr-btn st-pr-btn-sm" id="st-pr-step-btn" title="立即步进切换到下一节点">⏭️</button>
        <button class="st-pr-btn st-pr-btn-sm" id="st-pr-close-btn" title="关闭面板">✕</button>
      </div>
    </div>
    <div class="st-pr-status-bar">
      <span id="st-pr-status-banner-text" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">就绪</span>
      <span id="st-pr-status-pointer" style="font-family:monospace;color:var(--st-pr-quote);flex-shrink:0;"></span>
    </div>
    <div class="st-pr-tabs">
      <button class="st-pr-tab-btn st-pr-active" data-tab-target="queue">轮询队列</button>
      <button class="st-pr-tab-btn" data-tab-target="profiles">轮询方案</button>
      <button class="st-pr-tab-btn" data-tab-target="api_lib">API 库</button>
      <button class="st-pr-tab-btn" data-tab-target="ai_router">AI 裁判</button>
      <button class="st-pr-tab-btn" data-tab-target="rules">设置与同步</button>
    </div>
    <div class="st-pr-body" id="st-pr-panel-body"></div>
  `;

  doc.body.appendChild(panel);

  // 面板头部拖拽
  const dragHandle = panel.querySelector('#st-pr-drag-handle');
  let isDragging = false;
  let startX = 0;
  let startY = 0;
  let initialLeft = 0;
  let initialTop = 0;

  function getPointerXY(ev) {
    if (ev.touches && ev.touches.length > 0) {
      return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    }
    return { x: ev.clientX, y: ev.clientY };
  }

  function onDragStart(e) {
    if (e.target.closest('button, select, input')) return;
    isDragging = true;
    const pt = getPointerXY(e);
    const rect = panel.getBoundingClientRect();
    startX = pt.x;
    startY = pt.y;
    initialLeft = rect.left;
    initialTop = rect.top;
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    panel.style.left = `${initialLeft}px`;
    panel.style.top = `${initialTop}px`;
  }

  function onDragMove(e) {
    if (!isDragging) return;
    if (e.cancelable) e.preventDefault();
    const pt = getPointerXY(e);
    const maxLeft = Math.max(10, win.innerWidth - 80);
    const maxTop = Math.max(10, win.innerHeight - 60);
    panel.style.left = `${Math.max(4, Math.min(maxLeft, initialLeft + (pt.x - startX)))}px`;
    panel.style.top = `${Math.max(4, Math.min(maxTop, initialTop + (pt.y - startY)))}px`;
  }

  function onDragEnd() {
    isDragging = false;
  }

  dragHandle.addEventListener('mousedown', onDragStart);
  win.addEventListener('mousemove', onDragMove, { passive: false });
  win.addEventListener('mouseup', onDragEnd);
  dragHandle.addEventListener('touchstart', onDragStart, { passive: true });
  win.addEventListener('touchmove', onDragMove, { passive: false });
  win.addEventListener('touchend', onDragEnd);

  panel.querySelector('#st-pr-theme-selector').addEventListener('change', (e) => {
    const s = getState();
    s.uiTheme = /** @type {HTMLSelectElement} */ (e.target).value || 'night';
    applyPanelThemeAttr();
    saveState();
  });

  const bodyEl = panel.querySelector('#st-pr-panel-body');

  panel.querySelector('#st-pr-close-btn').addEventListener('click', () => {
    if (flushVisibleInputsToState(bodyEl)) saveState();
    togglePanel(false);
  });

  panel.querySelector('#st-pr-toggle-polling-btn').addEventListener('click', () => {
    if (flushVisibleInputsToState(bodyEl)) saveState();
    togglePollingDirect();
  });

  panel.querySelector('#st-pr-step-btn').addEventListener('click', () => {
    if (flushVisibleInputsToState(bodyEl)) saveState();
    stepToNextQueueNode();
  });

  panel.querySelectorAll('.st-pr-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (flushVisibleInputsToState(bodyEl)) saveState();
      uiState.activeTab = btn.getAttribute('data-tab-target') || 'queue';
      uiState.inlinePromptMode = '';
      if (uiState.activeTab === 'api_lib' || uiState.activeTab === 'profiles') {
        refreshTavernSecretState().then(() => {
          bumpStateRev();
          renderActiveTabIfNeeded();
        });
      }
      bumpStateRev();
      renderActiveTabIfNeeded();
    });
  });

  bodyEl.addEventListener('click', async (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    const btn = target.closest('[data-action], #st-pr-add-queue-node, #st-pr-toggle-queue-sort');
    if (!btn) return;

    const st = getState();

    if (btn.id === 'st-pr-toggle-queue-sort') {
      uiState.queueSortMode = !uiState.queueSortMode;
      bumpStateRev();
      renderActiveTabIfNeeded();
      return;
    }

    if (btn.id === 'st-pr-add-queue-node') {
      const defaultProf = st.profiles[0];
      if (!defaultProf) return;
      st.queue.push({
        id: `q_${Date.now()}`,
        profileId: defaultProf.id,
        repeatCount: 2,
        enabled: true,
      });
      saveState();
      renderActiveTabIfNeeded();
      return;
    }

    const action = btn.getAttribute('data-action');
    const idx = parseInt(btn.getAttribute('data-idx') || '', 10);
    const apiId = btn.getAttribute('data-api-id');

    if (action === 'confirm-inline-prompt') {
      await handleConfirmInlinePrompt();
    } else if (action === 'cancel-inline-prompt') {
      uiState.inlinePromptMode = '';
      uiState.inlinePromptTargetId = '';
      uiState.inlinePromptValue = '';
      uiState.inlinePromptGroupValue = '';
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'jump-to-api-lib') {
      uiState.activeTab = 'api_lib';
      uiState.inlinePromptMode = '';
      await refreshTavernSecretState();
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'select-api-group') {
      uiState.activeApiGroup = btn.getAttribute('data-group') || '__ALL__';
      uiState.inlinePromptMode = '';
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'prompt-add-api-group') {
      uiState.inlinePromptMode = 'add_api_group';
      uiState.inlinePromptValue = '';
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'delete-api-group') {
      const grpToDel = btn.getAttribute('data-group') || '';
      if (grpToDel) {
        st.apiGroups = st.apiGroups.filter((g) => g !== grpToDel);
        st.savedApis.forEach((a) => {
          if (a.group === grpToDel) a.group = '';
        });
        uiState.activeApiGroup = '__ALL__';
        uiState.statusBannerText = `🗑️ 已删除分组「${grpToDel}」（组内方案已移至未分组）`;
        saveState();
        renderActiveTabIfNeeded();
      }
    } else if (action === 'toggle-inject-rules') {
      flushVisibleInputsToState(bodyEl);
      st.aiRouter.injectRulesExpanded = !st.aiRouter.injectRulesExpanded;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'toggle-live-preview') {
      flushVisibleInputsToState(bodyEl);
      st.aiRouter.livePreviewExpanded = !st.aiRouter.livePreviewExpanded;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'refresh-live-preview') {
      if (flushVisibleInputsToState(bodyEl)) saveState();
      bumpStateRev();
      fingerprints.aiRouterTab = '';
      renderActiveTabIfNeeded();
    } else if (action === 'reset-inject-rules') {
      Object.assign(st.aiRouter, cloneDeep(DEFAULT_INJECT_RULES));
      syncRouterToActiveJudgeScheme(st.aiRouter);
      uiState.statusBannerText = '✅ 已恢复所有裁判注入规则、阈值与话术模板为默认值';
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'toggle-judge-logs') {
      st.aiRouter.logsExpanded = !st.aiRouter.logsExpanded;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'clear-judge-logs') {
      st.aiRouter.decisionLogs = [];
      uiState.statusBannerText = '🗑️ 已清空 AI 裁判决策日志';
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'prompt-save-current-api') {
      await refreshTavernSecretState();
      const snap = readCurrentTavernApiSnapshot();
      uiState.inlinePromptMode = 'save_current_api';
      uiState.inlinePromptValue = snap.defaultName;
      uiState.inlinePromptGroupValue =
        uiState.activeApiGroup !== '__ALL__' && uiState.activeApiGroup !== '__UNGROUPED__'
          ? uiState.activeApiGroup
          : guessApiGroupByModel(snap.model, snap.defaultName);
      uiState.inlinePromptProxyPreset = snap.source === 'custom' ? '' : snap.proxyPreset || '';
      uiState.inlinePromptProxyUrl =
        snap.source === 'custom' ? snap.customUrl || '' : snap.reverseProxy || '';
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'switch-saved-api-now' && apiId) {
      const targetApi = getSavedApiById(apiId);
      if (targetApi) {
        await applySavedApiConfigToTavern(targetApi);
        const cleanProxy =
          targetApi.source === 'custom' ? '' : normalizeProxyPresetName(targetApi.proxyPreset);
        const proxyHint =
          targetApi.source === 'custom'
            ? targetApi.customUrl
              ? ` · 🌐${formatShortUrlHost(targetApi.customUrl)}`
              : ''
            : cleanProxy
              ? ` · 🔀${cleanProxy}`
              : targetApi.reverseProxy
                ? ` · 🔀${formatShortUrlHost(targetApi.reverseProxy)}`
                : '';
        uiState.statusBannerText = `⚡ 已切换至 API：「${targetApi.name}」${proxyHint}${targetApi.secretLabel ? ` (🔑${targetApi.secretLabel})` : ''}`;
        saveState();
        renderActiveTabIfNeeded();
      }
    } else if (action === 'overwrite-saved-api' && apiId) {
      const targetApi = getSavedApiById(apiId);
      if (targetApi) {
        await refreshTavernSecretState();
        const snap = readCurrentTavernApiSnapshot();
        targetApi.source = snap.source;
        targetApi.sourceLabel = snap.sourceLabel;
        targetApi.model = snap.model;
        targetApi.customUrl = snap.customUrl;
        targetApi.proxyPreset = snap.proxyPreset;
        targetApi.reverseProxy = snap.reverseProxy;
        targetApi.proxyPassword = snap.proxyPassword;
        targetApi.hasProxyConfig = true;
        targetApi.vertexAuthMode = snap.vertexAuthMode;
        targetApi.vertexRegion = snap.vertexRegion;
        targetApi.vertexProjectId = snap.vertexProjectId;
        targetApi.secretId = snap.secretId;
        targetApi.secretLabel = snap.secretLabel;
        targetApi.updatedAt = new Date().toLocaleTimeString();
        const proxyHint =
          snap.source === 'custom'
            ? snap.customUrl
              ? ` · 🌐${formatShortUrlHost(snap.customUrl)}`
              : ''
            : snap.proxyPreset
              ? ` · 🔀${snap.proxyPreset}`
              : snap.reverseProxy
                ? ` · 🔀${formatShortUrlHost(snap.reverseProxy)}`
                : '';
        uiState.statusBannerText = `🔄 已更新 API：「${targetApi.name}」${proxyHint}${snap.secretLabel ? ` (🔑${snap.secretLabel})` : ''}`;
        saveState();
        renderActiveTabIfNeeded();
      }
    } else if (action === 'rename-saved-api' && apiId) {
      const targetApi = getSavedApiById(apiId);
      if (targetApi) {
        uiState.inlinePromptMode = 'rename_saved_api';
        uiState.inlinePromptTargetId = apiId;
        uiState.inlinePromptValue = targetApi.name;
        uiState.inlinePromptGroupValue = targetApi.group || '';
        uiState.inlinePromptProxyPreset =
          targetApi.source === 'custom' ? '' : normalizeProxyPresetName(targetApi.proxyPreset);
        uiState.inlinePromptProxyUrl =
          targetApi.source === 'custom'
            ? targetApi.customUrl || ''
            : targetApi.reverseProxy || '';
        bumpStateRev();
        renderActiveTabIfNeeded();
      }
    } else if (action === 'delete-saved-api' && apiId) {
      if (st.savedApis.length <= 1) {
        uiState.statusBannerText = '至少保留一条已保存 API 方案';
        syncHeaderAndBadgesInPlace();
        return;
      }
      st.savedApis = st.savedApis.filter((a) => a.id !== apiId);
      st.profiles.forEach((p) => {
        if (p.savedApiId === apiId) {
          p.savedApiId = st.savedApis[0] ? st.savedApis[0].id : '';
        }
      });
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'open-external-entry-states-modal') {
      const extModal = doc.getElementById('st-entry-states-floating-modal');
      const extWand = doc.getElementById('st-es-wand-item');
      if (extWand) {
        extWand.click();
      } else if (extModal) {
        extModal.classList.add('es-open');
      } else {
        uiState.statusBannerText = '提示：请确保已启用《预设条目状态管理》扩展或脚本';
        syncHeaderAndBadgesInPlace();
      }
    } else if (action === 'save-profile-form') {
      flushVisibleInputsToState(bodyEl);
      flushLocalSaveNow();
      const prof = getProfileById(uiState.editingProfileId);
      uiState.statusBannerText = `💾 已保存轮询方案：「${prof ? prof.name : ''}」`;
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'prompt-save-as-profile') {
      if (flushVisibleInputsToState(bodyEl)) saveState();
      const srcProf = getProfileById(uiState.editingProfileId);
      if (!srcProf) return;
      uiState.inlinePromptMode = 'save_as_profile';
      uiState.inlinePromptValue = `${srcProf.name} (副本)`;
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'prompt-new-queue-plan') {
      uiState.inlinePromptMode = 'new_queue_plan';
      uiState.inlinePromptValue = `轮询队列 #${st.queuePlans.length + 1}`;
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'prompt-save-as-queue-plan') {
      const activePlan = syncActiveQueuePlanItems();
      uiState.inlinePromptMode = 'save_as_queue_plan';
      uiState.inlinePromptValue = `${activePlan ? activePlan.name : '队列'} (副本)`;
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'prompt-rename-queue-plan') {
      const activePlan = syncActiveQueuePlanItems();
      uiState.inlinePromptMode = 'rename_queue_plan';
      uiState.inlinePromptValue = activePlan ? activePlan.name : '';
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'delete-queue-plan') {
      if (st.queuePlans.length <= 1) {
        uiState.statusBannerText = '至少保留一套轮询队列';
        syncHeaderAndBadgesInPlace();
        return;
      }
      const deletedId = st.activeQueuePlanId;
      st.queuePlans = st.queuePlans.filter((qp) => qp.id !== deletedId);
      const nextPlan = st.queuePlans[0];
      if (nextPlan) {
        st.activeQueuePlanId = nextPlan.id;
        st.queue = Array.isArray(nextPlan.items) ? nextPlan.items : [];
      }
      st.currentQueueIndex = 0;
      st.currentStepInNode = 0;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'save-ai-router-form') {
      flushVisibleInputsToState(bodyEl);
      syncRouterToActiveJudgeScheme(st.aiRouter);
      flushLocalSaveNow();
      uiState.statusBannerText = '💾 已保存 AI 裁判配置与当前方案';
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'prompt-save-as-judge-scheme') {
      if (flushVisibleInputsToState(bodyEl)) saveState();
      const schemes = st.aiRouter.judgeSchemes || DEFAULT_JUDGE_SCHEMES;
      const cur = schemes.find((s) => s.id === st.aiRouter.activeJudgeSchemeId) || schemes[0];
      uiState.inlinePromptMode = 'save_as_judge_scheme';
      uiState.inlinePromptValue = `${cur ? cur.name : '裁判方案'} (自定义)`;
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'prompt-rename-judge-scheme') {
      const schemes = st.aiRouter.judgeSchemes || DEFAULT_JUDGE_SCHEMES;
      const cur = schemes.find((s) => s.id === st.aiRouter.activeJudgeSchemeId) || schemes[0];
      uiState.inlinePromptMode = 'rename_judge_scheme';
      uiState.inlinePromptValue = cur ? cur.name : '';
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'delete-judge-scheme') {
      const schemes = st.aiRouter.judgeSchemes || [];
      if (schemes.length <= 1) {
        uiState.statusBannerText = '至少保留一套裁判方案';
        syncHeaderAndBadgesInPlace();
        return;
      }
      const deletedId = st.aiRouter.activeJudgeSchemeId;
      if (DEFAULT_JUDGE_SCHEMES.some((def) => def.id === deletedId)) {
        if (!Array.isArray(st.aiRouter.deletedBuiltInSchemeIds)) {
          st.aiRouter.deletedBuiltInSchemeIds = [];
        }
        if (!st.aiRouter.deletedBuiltInSchemeIds.includes(deletedId)) {
          st.aiRouter.deletedBuiltInSchemeIds.push(deletedId);
        }
      }
      st.aiRouter.judgeSchemes = schemes.filter((s) => s.id !== deletedId);
      const first = st.aiRouter.judgeSchemes[0];
      if (first) {
        applyJudgeSchemeToRouter(st.aiRouter, first);
      }
      uiState.statusBannerText = `🗑️ 已删除裁判方案，当前切换为：「${first ? first.name : ''}」`;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'move-up' && idx > 0) {
      const tmp = st.queue[idx - 1];
      st.queue[idx - 1] = st.queue[idx];
      st.queue[idx] = tmp;
      if (st.currentQueueIndex === idx) st.currentQueueIndex = idx - 1;
      else if (st.currentQueueIndex === idx - 1) st.currentQueueIndex = idx;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'move-down' && idx < st.queue.length - 1) {
      const tmp = st.queue[idx + 1];
      st.queue[idx + 1] = st.queue[idx];
      st.queue[idx] = tmp;
      if (st.currentQueueIndex === idx) st.currentQueueIndex = idx + 1;
      else if (st.currentQueueIndex === idx + 1) st.currentQueueIndex = idx;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'start-here' && !Number.isNaN(idx)) {
      st.currentQueueIndex = idx;
      st.currentStepInNode = 0;
      const node = st.queue[idx];
      const prof = node ? getProfileById(node.profileId) : null;
      if (prof) {
        await applyProfileToTavern(prof, '设为起点');
      }
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'delete-node' && !Number.isNaN(idx)) {
      if (idx >= 0 && idx < st.queue.length) {
        st.queue.splice(idx, 1);
        if (idx < st.currentQueueIndex) {
          st.currentQueueIndex = Math.max(0, st.currentQueueIndex - 1);
        } else if (idx === st.currentQueueIndex) {
          st.currentStepInNode = 0;
          if (st.currentQueueIndex >= st.queue.length) {
            st.currentQueueIndex = Math.max(0, st.queue.length - 1);
          }
        }
        saveState();
        renderActiveTabIfNeeded();
      }
    } else if (action === 'create-profile') {
      if (flushVisibleInputsToState(bodyEl)) saveState();
      const newId = `prof_${Date.now()}`;
      const activePreset = getCurrentActivePresetNameFromDOM();
      st.profiles.push({
        id: newId,
        name: `新方案 ${st.profiles.length + 1}`,
        savedApiId: st.savedApis[0] ? st.savedApis[0].id : '',
        presetName: activePreset || '',
        entryStateVersionId: '',
        entryStateVersionName: '',
        description: '',
      });
      uiState.editingProfileId = newId;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'delete-profile') {
      if (st.profiles.length <= 1) {
        uiState.statusBannerText = '至少保留一个轮询方案';
        syncHeaderAndBadgesInPlace();
        return;
      }
      const deletedProfId = uiState.editingProfileId;
      const deletedProf = getProfileById(deletedProfId);
      st.profiles = st.profiles.filter((p) => p.id !== deletedProfId);
      uiState.editingProfileId = st.profiles[0].id;

      // 级联清理所有轮询队列与关键词规则中指向已删除方案的悬空引用
      let removedNodeCount = 0;
      let removedRuleCount = 0;
      (st.queuePlans || []).forEach((qp) => {
        if (!Array.isArray(qp.items)) return;
        const isActivePlan = qp.id === st.activeQueuePlanId;
        const origActiveIdx = st.currentQueueIndex;
        let removedBeforeActive = 0;
        let activeNodeRemoved = false;
        const nextItems = [];
        qp.items.forEach((item, itemIdx) => {
          if (item && item.profileId === deletedProfId) {
            removedNodeCount += 1;
            if (isActivePlan) {
              if (itemIdx < origActiveIdx) removedBeforeActive += 1;
              else if (itemIdx === origActiveIdx) activeNodeRemoved = true;
            }
          } else {
            nextItems.push(item);
          }
        });
        qp.items = nextItems;
        if (isActivePlan) {
          st.queue = qp.items;
          st.currentQueueIndex = Math.max(0, origActiveIdx - removedBeforeActive);
          if (activeNodeRemoved) st.currentStepInNode = 0;
          if (st.currentQueueIndex >= st.queue.length) {
            st.currentQueueIndex = Math.max(0, st.queue.length - 1);
            st.currentStepInNode = 0;
          }
        }
      });
      if (Array.isArray(st.keywordRules)) {
        const beforeRules = st.keywordRules.length;
        st.keywordRules = st.keywordRules.filter((r) => r && r.targetProfileId !== deletedProfId);
        removedRuleCount = beforeRules - st.keywordRules.length;
      }
      if (st.aiRouter && st.aiRouter.currentActiveProfileId === deletedProfId) {
        st.aiRouter.currentActiveProfileId = st.profiles[0].id;
      }
      const cleanNotes = [];
      if (removedNodeCount > 0) cleanNotes.push(`清理 ${removedNodeCount} 个失效队列节点`);
      if (removedRuleCount > 0) cleanNotes.push(`清理 ${removedRuleCount} 条关键词规则`);
      uiState.statusBannerText = `🗑️ 已删除轮询方案：「${deletedProf ? deletedProf.name : ''}」${cleanNotes.length ? `（已自动${cleanNotes.join('、')}）` : ''}`;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'sync-current-tavern-preset') {
      flushVisibleInputsToState(bodyEl);
      const prof = getProfileById(uiState.editingProfileId);
      const activePreset = getCurrentActivePresetNameFromDOM();
      if (prof && activePreset) {
        prof.presetName = activePreset;
        prof.entryStateVersionId = '';
        prof.entryStateVersionName = '';
        uiState.statusBannerText = `已读取当前预设：${activePreset}`;
        saveState();
        renderActiveTabIfNeeded();
      }
    } else if (action === 'apply-profile-now') {
      if (flushVisibleInputsToState(bodyEl)) saveState();
      const prof = getProfileById(uiState.editingProfileId);
      if (prof) {
        await applyProfileToTavern(prof, '手动测试');
      }
    } else if (action === 'pull-ai-router-models') {
      if (uiState.isPullingJudgeModels) return;
      if (flushVisibleInputsToState(bodyEl)) saveState();
      const cleanUrl = String(st.aiRouter.apiUrl || '').trim();
      if (!cleanUrl) {
        uiState.statusBannerText = '⚠️ 请先填写外置裁判 API 地址 (URL)';
        syncHeaderAndBadgesInPlace();
        return;
      }
      uiState.isPullingJudgeModels = true;
      uiState.statusBannerText = '🔄 正在从外置裁判 URL 拉取模型列表...';
      bumpStateRev();
      renderActiveTabIfNeeded();
      const list = await pullExternalModelsForJudge(cleanUrl, st.aiRouter.apiKey);
      uiState.isPullingJudgeModels = false;
      if (list.length > 0) {
        st.aiRouter.availableModels = list;
        if (!st.aiRouter.model || !list.includes(st.aiRouter.model)) {
          st.aiRouter.model = list[0];
        }
        syncRouterToActiveJudgeScheme(st.aiRouter);
        uiState.statusBannerText = `✅ 外置裁判已成功拉取 ${list.length} 个模型`;
      } else {
        uiState.statusBannerText = '⚠️ 未能从该外置 URL 拉取到模型列表，请检查 URL 与 Key 或直接手填模型名';
      }
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'test-ai-router') {
      if (flushVisibleInputsToState(bodyEl)) saveState();
      await triggerAiJudge({ triggerLabel: '手动测试' });
    } else if (action === 'save-ball-settings') {
      flushVisibleInputsToState(bodyEl);
      fingerprints.floatingBall = '';
      flushLocalSaveNow();
      uiState.statusBannerText = '💾 已保存悬浮球设置';
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'upload-ball-image') {
      const fileInput = doc.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/*';
      fileInput.onchange = (ev) => {
        const input = /** @type {HTMLInputElement} */ (ev.target);
        const file = input.files && input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (loadEv) => {
          const img = new Image();
          img.onload = () => {
            const canvas = doc.createElement('canvas');
            canvas.width = 128;
            canvas.height = 128;
            const ctx = canvas.getContext('2d');
            if (ctx) ctx.drawImage(img, 0, 0, 128, 128);
            st.floatingBall.customImage = canvas.toDataURL('image/png', 0.85);
            saveState();
            renderActiveTabIfNeeded();
          };
          img.src = String((loadEv.target && loadEv.target.result) || '');
        };
        reader.readAsDataURL(file);
      };
      fileInput.click();
    } else if (action === 'clear-ball-image') {
      st.floatingBall.customImage = '';
      fingerprints.floatingBall = '';
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'sync-to-tavern-settings-now') {
      flushVisibleInputsToState(bodyEl);
      flushLocalSaveNow();
      uiState.syncStatusText = `✅ 已写入酒馆原生 settings.json (${new Date().toLocaleTimeString()}) · TT酒馆数据转移时自动携带`;
      uiState.statusBannerText = '💾 已写入酒馆原生设置 (extension_settings)，数据转移即可同步';
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'save-kw-rules') {
      flushVisibleInputsToState(bodyEl);
      flushLocalSaveNow();
      uiState.statusBannerText = `💾 已保存 ${st.keywordRules.length} 条关键词直达规则`;
      bumpStateRev();
      renderActiveTabIfNeeded();
    } else if (action === 'add-kw-rule') {
      flushVisibleInputsToState(bodyEl);
      st.keywordRules.push({
        id: `kw_${Date.now()}`,
        pattern: '',
        targetProfileId: st.profiles[0] ? st.profiles[0].id : '',
        enabled: true,
      });
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'delete-kw-rule' && !Number.isNaN(idx)) {
      flushVisibleInputsToState(bodyEl);
      st.keywordRules.splice(idx, 1);
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'export-config') {
      if (flushVisibleInputsToState(bodyEl)) saveState();
      const blob = new Blob([JSON.stringify(st, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = `智能轮询_v${VERSION}_配置备份.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } else if (action === 'import-config') {
      const fileInput = doc.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = '.json';
      fileInput.onchange = (ev) => {
        const input = /** @type {HTMLInputElement} */ (ev.target);
        const file = input.files && input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (loadEv) => {
          try {
            const imported = JSON.parse(String((loadEv.target && loadEv.target.result) || '{}'));
            if (Array.isArray(imported.profiles)) {
              replaceState(imported);
              renderActiveTabIfNeeded();
              uiState.statusBannerText = '✅ 配置已导入并写入酒馆原生设置';
              syncHeaderAndBadgesInPlace();
            } else {
              uiState.statusBannerText = '导入失败：未找到 profiles 字段';
              syncHeaderAndBadgesInPlace();
            }
          } catch (_) {
            uiState.statusBannerText = '导入失败：JSON 格式无效';
            syncHeaderAndBadgesInPlace();
          }
        };
        reader.readAsText(file);
      };
      fileInput.click();
    } else if (action === 'reset-config') {
      replaceState(cloneDeep(DEFAULT_STATE));
      renderActiveTabIfNeeded();
    }
  });

  bodyEl.addEventListener('change', (e) => {
    const t = /** @type {HTMLInputElement & HTMLSelectElement} */ (e.target);
    if (!t) return;
    const st = getState();

    if (t.id === 'st-pr-inline-prompt-proxy-preset') {
      uiState.inlinePromptProxyPreset = t.value;
      const selOpt = t.options && t.selectedIndex >= 0 ? t.options[t.selectedIndex] : null;
      const presetUrl = selOpt ? selOpt.getAttribute('data-proxy-url') || '' : '';
      const urlInput = /** @type {HTMLInputElement | null} */ (
        doc.getElementById('st-pr-inline-prompt-proxy-url')
      );
      if (urlInput && (presetUrl || !t.value)) {
        urlInput.value = presetUrl;
        uiState.inlinePromptProxyUrl = presetUrl;
      }
      return;
    }

    if (t.id === 'st-pr-chk-preset-only') {
      st.presetOnlyMode = Boolean(t.checked);
      uiState.statusBannerText = st.presetOnlyMode
        ? '🔒 已开启「只轮询预设」：一律使用当前 API，只换预设不换 API'
        : '🔓 已关闭「只轮询预设」：同时轮询预设与 API';
      saveState();
      renderActiveTabIfNeeded();
      return;
    }
    if (t.id === 'st-pr-chk-notify') {
      st.notifyOnSwitch = Boolean(t.checked);
      saveState();
      return;
    }
    if (t.id === 'st-pr-chk-failover') {
      st.failoverEnabled = Boolean(t.checked);
      saveState();
      return;
    }
    if (t.id === 'st-pr-queue-plan-selector') {
      const plan = switchActiveQueuePlan(t.value);
      st.currentQueueIndex = 0;
      st.currentStepInNode = 0;
      uiState.statusBannerText = `📋 已切换队列：「${plan ? plan.name : ''}」`;
      saveState();
      renderActiveTabIfNeeded();
      return;
    }
    if (t.id === 'st-pr-profile-selector') {
      if (flushVisibleInputsToState(bodyEl)) saveState();
      uiState.editingProfileId = t.value;
      uiState.inlinePromptMode = '';
      bumpStateRev();
      renderActiveTabIfNeeded();
      return;
    }
    if (t.id === 'st-pr-judge-scheme-selector') {
      flushVisibleInputsToState(bodyEl);
      syncRouterToActiveJudgeScheme(st.aiRouter);
      const schemes = st.aiRouter.judgeSchemes || DEFAULT_JUDGE_SCHEMES;
      const chosen = schemes.find((s) => s.id === t.value);
      if (chosen) {
        applyJudgeSchemeToRouter(st.aiRouter, chosen);
        uiState.statusBannerText = `⚖️ 已切换裁判方案：「${chosen.name}」`;
        saveState();
        renderActiveTabIfNeeded();
      }
      return;
    }

    const action = t.getAttribute('data-action');
    const idx = parseInt(t.getAttribute('data-idx') || '', 10);

    if (action === 'toggle-node' && !Number.isNaN(idx)) {
      st.queue[idx].enabled = Boolean(t.checked);
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'change-node-profile' && !Number.isNaN(idx)) {
      st.queue[idx].profileId = t.value;
      saveState();
      renderActiveTabIfNeeded();
    } else if (action === 'change-node-repeat' && !Number.isNaN(idx)) {
      st.queue[idx].repeatCount = Math.max(1, parseInt(t.value, 10) || 1);
      saveState();
    } else if (action === 'toggle-kw-rule' && !Number.isNaN(idx)) {
      st.keywordRules[idx].enabled = Boolean(t.checked);
      saveState();
    } else if (action === 'edit-kw-pattern' && !Number.isNaN(idx)) {
      st.keywordRules[idx].pattern = t.value;
      saveState();
    } else if (action === 'edit-kw-target' && !Number.isNaN(idx)) {
      st.keywordRules[idx].targetProfileId = t.value;
      saveState();
    }

    const profField = t.getAttribute('data-prof-field');
    if (profField) {
      const prof = getProfileById(uiState.editingProfileId);
      if (prof) {
        prof[profField] = t.value;
        if (profField === 'presetName') {
          prof.entryStateVersionId = '';
          prof.entryStateVersionName = '';
        } else if (profField === 'entryStateVersionId') {
          const selOpt = t.options && t.selectedIndex >= 0 ? t.options[t.selectedIndex] : null;
          prof.entryStateVersionName = selOpt ? selOpt.getAttribute('data-ver-name') || '' : '';
        }
        saveState();
        renderActiveTabIfNeeded();
      }
    }

    const aiField = t.getAttribute('data-ai-field');
    if (aiField) {
      if (t.type === 'checkbox') {
        st.aiRouter[aiField] = Boolean(t.checked);
      } else if (t.type === 'number') {
        const parsed = parseFloat(t.value);
        st.aiRouter[aiField] = Number.isNaN(parsed) ? 0 : parsed;
      } else {
        st.aiRouter[aiField] = t.value;
      }

      syncRouterToActiveJudgeScheme(st.aiRouter);
      saveState();
      renderActiveTabIfNeeded();
    }

    const fbField = t.getAttribute('data-fb-field');
    if (fbField) {
      if (t.type === 'checkbox') {
        st.floatingBall[fbField] = Boolean(t.checked);
      } else if (t.type === 'range' || t.type === 'number') {
        st.floatingBall[fbField] = parseFloat(t.value);
      } else {
        st.floatingBall[fbField] = t.value;
      }
      fingerprints.floatingBall = '';
      saveState();
      renderActiveTabIfNeeded();
    }
  });

  // 队列节点长按拖拽 & 排序模式手柄拖拽
  let pressTimer = null;
  let dragState = null;

  function clearDropMarkers() {
    const list = bodyEl.querySelector('#st-pr-queue-list');
    if (!list) return;
    list.querySelectorAll('.st-pr-queue-item').forEach((el) => {
      el.classList.remove('st-pr-dragging', 'st-pr-drop-before', 'st-pr-drop-after');
    });
  }

  function cancelPressTimer() {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
  }

  function reorderQueueIndex(fromIdx, toIdx) {
    const st = getState();
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= st.queue.length ||
      toIdx >= st.queue.length
    ) {
      return;
    }
    const curNode = st.queue[st.currentQueueIndex];
    const moved = st.queue.splice(fromIdx, 1)[0];
    st.queue.splice(toIdx, 0, moved);
    if (curNode) {
      const newCurIdx = st.queue.indexOf(curNode);
      if (newCurIdx >= 0) st.currentQueueIndex = newCurIdx;
    }
    uiState.statusBannerText = `↕️ 已调整队列顺序：#${toIdx + 1}`;
    saveState();
    renderActiveTabIfNeeded();
  }

  function beginDrag(itemEl, fromIdx, y) {
    clearDropMarkers();
    dragState = { fromIdx, toIdx: fromIdx, startY: y };
    itemEl.classList.add('st-pr-dragging');
    if (win.navigator && typeof win.navigator.vibrate === 'function') {
      try {
        win.navigator.vibrate(15);
      } catch (_) {}
    }
  }

  bodyEl.addEventListener(
    'touchstart',
    (ev) => {
      const st = getState();
      if (uiState.activeTab !== 'queue' || st.queue.length < 2) return;
      const target = /** @type {HTMLElement} */ (ev.target);
      const handleEl = target.closest('[data-drag-handle="true"]');
      const itemEl = target.closest('.st-pr-queue-item');
      if (!itemEl) return;
      const fromIdx = parseInt(itemEl.getAttribute('data-queue-idx') || '', 10);
      if (Number.isNaN(fromIdx)) return;
      const pt = ev.touches && ev.touches[0];
      if (!pt) return;

      if (handleEl) {
        beginDrag(itemEl, fromIdx, pt.clientY);
        return;
      }
      if (target.closest('select, input, button, label')) return;
      cancelPressTimer();
      dragState = { pending: true, startX: pt.clientX, startY: pt.clientY, fromIdx, itemEl };
      pressTimer = setTimeout(() => {
        if (dragState && dragState.pending) {
          beginDrag(itemEl, fromIdx, pt.clientY);
        }
      }, 300);
    },
    { passive: true },
  );

  bodyEl.addEventListener('mousedown', (ev) => {
    const st = getState();
    if (ev.button !== 0 || uiState.activeTab !== 'queue' || st.queue.length < 2) return;
    const target = /** @type {HTMLElement} */ (ev.target);
    const handleEl = target.closest('[data-drag-handle="true"]');
    const itemEl = target.closest('.st-pr-queue-item');
    if (!itemEl) return;
    const fromIdx = parseInt(itemEl.getAttribute('data-queue-idx') || '', 10);
    if (Number.isNaN(fromIdx)) return;

    if (handleEl) {
      beginDrag(itemEl, fromIdx, ev.clientY);
      return;
    }
    if (target.closest('select, input, button, label')) return;
    cancelPressTimer();
    dragState = { pending: true, startX: ev.clientX, startY: ev.clientY, fromIdx, itemEl };
    pressTimer = setTimeout(() => {
      if (dragState && dragState.pending) {
        beginDrag(itemEl, fromIdx, ev.clientY);
      }
    }, 300);
  });

  function handleQueueDragMove(clientX, clientY, ev) {
    if (!dragState) return;
    if (dragState.pending) {
      if (Math.abs(clientX - dragState.startX) > 8 || Math.abs(clientY - dragState.startY) > 8) {
        cancelPressTimer();
        dragState = null;
      }
      return;
    }
    if (ev && ev.cancelable) ev.preventDefault();
    const list = bodyEl.querySelector('#st-pr-queue-list');
    if (!list) return;
    const items = Array.from(list.querySelectorAll('.st-pr-queue-item'));
    let targetIdx = dragState.fromIdx;
    for (let i = 0; i < items.length; i++) {
      const rect = items[i].getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom) {
        targetIdx = i;
        break;
      }
      if (clientY < rect.top) {
        targetIdx = i;
        break;
      }
      if (i === items.length - 1 && clientY > rect.bottom) {
        targetIdx = i;
      }
    }
    dragState.toIdx = targetIdx;
    items.forEach((el, idx) => {
      el.classList.remove('st-pr-drop-before', 'st-pr-drop-after');
      if (idx === targetIdx && idx !== dragState.fromIdx) {
        el.classList.add(
          targetIdx < dragState.fromIdx ? 'st-pr-drop-before' : 'st-pr-drop-after',
        );
      }
    });
  }

  function finishQueueDrag() {
    cancelPressTimer();
    if (!dragState) return;
    const active = !dragState.pending;
    const fromIdx = dragState.fromIdx;
    const toIdx = dragState.toIdx;
    dragState = null;
    clearDropMarkers();
    if (active && typeof toIdx === 'number' && toIdx !== fromIdx) {
      reorderQueueIndex(fromIdx, toIdx);
    }
  }

  function onWinTouchMove(ev) {
    if (!dragState) return;
    const pt = ev.touches && ev.touches[0];
    if (pt) handleQueueDragMove(pt.clientX, pt.clientY, ev);
  }

  function onWinMouseMove(ev) {
    if (!dragState) return;
    handleQueueDragMove(ev.clientX, ev.clientY, ev);
  }

  win.addEventListener('touchmove', onWinTouchMove, { passive: false });
  win.addEventListener('mousemove', onWinMouseMove);
  win.addEventListener('touchend', finishQueueDrag);
  win.addEventListener('touchcancel', finishQueueDrag);
  win.addEventListener('mouseup', finishQueueDrag);

  panelCleanupFns.push(() => {
    cancelPressTimer();
    win.removeEventListener('mousemove', onDragMove);
    win.removeEventListener('mouseup', onDragEnd);
    win.removeEventListener('touchmove', onDragMove);
    win.removeEventListener('touchend', onDragEnd);
    win.removeEventListener('touchmove', onWinTouchMove);
    win.removeEventListener('mousemove', onWinMouseMove);
    win.removeEventListener('touchend', finishQueueDrag);
    win.removeEventListener('touchcancel', finishQueueDrag);
    win.removeEventListener('mouseup', finishQueueDrag);
    panel.remove();
  });

  syncHeaderAndBadgesInPlace();
  return panel;
}

export function unmountPanelDOM() {
  while (panelCleanupFns.length > 0) {
    const fn = panelCleanupFns.pop();
    try {
      if (fn) fn();
    } catch (_) {}
  }
  const p = getHostDocument().getElementById('st-pr-floating-panel');
  if (p) p.remove();
}
