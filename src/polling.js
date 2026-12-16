/**
 * 核心轮询调度与方案执行引擎
 * 负责应用方案（API + 预设 + 条目状态版本）、关键词直达规则、回合步进与故障切换。
 */

import { getQueueCandidateProfiles, runIndependentAiRouter } from './ai-router.js';
import {
  executeTavernSlash,
  getHostDocument,
  showToast,
  triggerNativeChange,
} from './context.js';
import {
  applyEntryStateVersionToTavern,
  getCurrentActivePresetNameFromDOM,
} from './presets.js';
import {
  getProfileById,
  getSavedApiById,
  getState,
  saveState,
  syncActiveQueuePlanItems,
  uiState,
} from './state.js';
import { applySavedApiConfigToTavern } from './tavern-api.js';

/** @type {(() => void) | null} */
let uiRefreshHook = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let entryStateApplyTimer = null;
let entryStateApplySeq = 0;

export function registerUiRefreshHook(fn) {
  uiRefreshHook = fn;
}

function requestUiRefresh() {
  if (typeof uiRefreshHook === 'function') {
    uiRefreshHook();
  }
}

export async function applyProfileToTavern(profile, triggerReason) {
  if (!profile) return false;
  const doc = getHostDocument();
  const state = getState();

  try {
    const savedApi = getSavedApiById(profile.savedApiId);

    if (!state.presetOnlyMode && savedApi) {
      await applySavedApiConfigToTavern(savedApi);
    }

    const targetPreset = String(profile.presetName || '').trim();
    let didSwitchPreset = false;
    if (targetPreset) {
      const currentPreset = getCurrentActivePresetNameFromDOM();
      if (currentPreset !== targetPreset) {
        didSwitchPreset = true;
        let switched = false;
        const oaiPresetSel = /** @type {HTMLSelectElement | null} */ (
          doc.querySelector('#settings_preset_openai')
        );
        if (oaiPresetSel && oaiPresetSel.options) {
          for (let i = 0; i < oaiPresetSel.options.length; i++) {
            const opt = oaiPresetSel.options[i];
            if (
              (opt.textContent || '').trim() === targetPreset ||
              (opt.value || '').trim() === targetPreset
            ) {
              if (oaiPresetSel.value !== opt.value) {
                oaiPresetSel.value = opt.value;
                triggerNativeChange(oaiPresetSel);
              }
              switched = true;
              break;
            }
          }
        }
        if (!switched) {
          await executeTavernSlash(`/preset ${targetPreset}`);
        }
      }
    }

    // 每次切换递增序号并清理旧定时器，防止连续快速切换时旧条目状态覆盖新方案
    const applySeq = ++entryStateApplySeq;
    if (entryStateApplyTimer) {
      clearTimeout(entryStateApplyTimer);
      entryStateApplyTimer = null;
    }

    if (profile.entryStateVersionId || profile.entryStateVersionName) {
      const delayMs = didSwitchPreset ? 150 : 30;
      entryStateApplyTimer = setTimeout(() => {
        entryStateApplyTimer = null;
        if (applySeq !== entryStateApplySeq) return;
        applyEntryStateVersionToTavern(
          targetPreset || getCurrentActivePresetNameFromDOM(),
          profile.entryStateVersionId,
          profile.entryStateVersionName,
        );
      }, delayMs);
    }

    if (state.aiRouter.currentActiveProfileId !== profile.id) {
      state.aiRouter.currentActiveProfileId = profile.id;
      state.aiRouter.turnsOnCurrentProfile = 0;
    }

    state.totalSwitchesCount = (state.totalSwitchesCount || 0) + 1;
    const apiLabel = state.presetOnlyMode
      ? '当前API(只轮询预设)'
      : savedApi
        ? savedApi.name
        : '保持当前API';
    const stateLabel = profile.entryStateVersionName
      ? ` · 状态:${profile.entryStateVersionName}`
      : '';
    uiState.statusBannerText =
      `已切【${profile.name}】${apiLabel}${stateLabel}${triggerReason ? ` (${triggerReason})` : ''}`;
    saveState();

    if (state.notifyOnSwitch) {
      showToast(
        'info',
        `${targetPreset ? `预设: ${targetPreset}${stateLabel} | ` : ''}API: ${apiLabel}`,
        `🔄 智能轮询: ${profile.name}`,
        { timeOut: 1800 },
      );
    }
    return true;
  } catch (err) {
    uiState.statusBannerText = `切换异常: ${err && err.message ? err.message : String(err)}`;
    requestUiRefresh();
    return false;
  }
}

export function checkKeywordRulesMatch(latestText) {
  const state = getState();
  if (!latestText || !Array.isArray(state.keywordRules)) return null;
  for (let i = 0; i < state.keywordRules.length; i++) {
    const rule = state.keywordRules[i];
    if (!rule || !rule.enabled || !rule.pattern) continue;
    try {
      const reg = new RegExp(rule.pattern, 'i');
      if (reg.test(latestText)) {
        const prof = getProfileById(rule.targetProfileId);
        if (prof) return { rule, profile: prof };
      }
    } catch (_) {}
  }
  return null;
}

export function togglePollingDirect() {
  const state = getState();
  state.pollingEnabled = !state.pollingEnabled;
  if (state.pollingEnabled) {
    syncActiveQueuePlanItems();
    const enabledIndexes = [];
    state.queue.forEach((item, idx) => {
      if (item && item.enabled) enabledIndexes.push(idx);
    });
    if (enabledIndexes.length > 0 && !enabledIndexes.includes(state.currentQueueIndex)) {
      state.currentQueueIndex = enabledIndexes[0];
      state.currentStepInNode = 0;
    }
    const curNode = state.queue[state.currentQueueIndex];
    if (curNode && curNode.profileId) {
      state.aiRouter.currentActiveProfileId = curNode.profileId;
    }
    uiState.statusBannerText = '🟢 轮询已开启（保持当前配置直接开聊，回复结束后按队列轮询）';
    showToast('success', '保持当前配置直接开聊，生成结束后将按当前队列轮询', '▶️ 智能轮询已启动', {
      timeOut: 1600,
    });
  } else {
    uiState.statusBannerText = '⏸ 轮询已关闭';
    showToast('info', '智能轮询已暂停', '⏸ 轮询已关闭', { timeOut: 1300 });
  }
  saveState();
  requestUiRefresh();
}

export async function stepToNextQueueNode(forceDifferentFromId, customReason) {
  const state = getState();
  syncActiveQueuePlanItems();
  const enabledIndexes = [];
  state.queue.forEach((item, idx) => {
    if (item && item.enabled) enabledIndexes.push(idx);
  });
  if (enabledIndexes.length === 0) {
    uiState.statusBannerText = '队列中没有启用的节点';
    requestUiRefresh();
    return;
  }

  let nextPos = 0;
  const curPos = enabledIndexes.indexOf(state.currentQueueIndex);
  if (curPos >= 0) {
    nextPos = (curPos + 1) % enabledIndexes.length;
  }

  if (forceDifferentFromId && enabledIndexes.length > 1) {
    for (let step = 1; step <= enabledIndexes.length; step++) {
      const candidateIdx = enabledIndexes[(Math.max(0, curPos) + step) % enabledIndexes.length];
      const candidateNode = state.queue[candidateIdx];
      if (candidateNode && candidateNode.profileId !== forceDifferentFromId) {
        nextPos = enabledIndexes.indexOf(candidateIdx);
        break;
      }
    }
  }

  state.currentQueueIndex = enabledIndexes[nextPos];
  state.currentStepInNode = 0;

  const targetNode = state.queue[state.currentQueueIndex];
  const prof = getProfileById(targetNode.profileId);
  if (prof) {
    await applyProfileToTavern(prof, customReason || `手动步进 #${state.currentQueueIndex + 1}`);
  }
  saveState();
  requestUiRefresh();
}

export async function triggerAiJudge(options = {}) {
  return runIndependentAiRouter({
    ...options,
    applyProfile: applyProfileToTavern,
    onUiRefresh: requestUiRefresh,
  });
}

export async function advancePollingTurn(latestMessageText) {
  const state = getState();
  if (!state.pollingEnabled) return;

  syncActiveQueuePlanItems();
  const enabledIndexes = [];
  state.queue.forEach((item, idx) => {
    if (item && item.enabled) enabledIndexes.push(idx);
  });
  if (enabledIndexes.length === 0) return;

  if (!enabledIndexes.includes(state.currentQueueIndex)) {
    state.currentQueueIndex = enabledIndexes[0];
    state.currentStepInNode = 0;
  }

  const activeNode = state.queue[state.currentQueueIndex];
  const activeNodeProf = activeNode ? getProfileById(activeNode.profileId) : null;
  const queueCandidates = getQueueCandidateProfiles();

  const currentProf =
    queueCandidates.find((p) => p.id === state.aiRouter.currentActiveProfileId) ||
    activeNodeProf ||
    queueCandidates[0];

  if (currentProf) {
    state.aiRouter.currentActiveProfileId = currentProf.id;
  }

  state.aiRouter.turnsOnCurrentProfile = (state.aiRouter.turnsOnCurrentProfile || 0) + 1;
  state.aiRouter.turnsSinceLastJudge = (state.aiRouter.turnsSinceLastJudge || 0) + 1;

  const kwMatch = checkKeywordRulesMatch(latestMessageText);
  if (kwMatch) {
    await applyProfileToTavern(kwMatch.profile, '关键词触发');
    requestUiRefresh();
    return;
  }

  if (state.aiRouter.enabled && state.aiRouter.mode !== 'manual_only') {
    const minTurns = Math.max(1, parseInt(state.aiRouter.minTurnsBeforeSwitch, 10) || 1);
    if (state.aiRouter.turnsOnCurrentProfile < minTurns) {
      uiState.statusBannerText =
        `🔒 保底锁定【${currentProf ? currentProf.name : '当前方案'}】(${state.aiRouter.turnsOnCurrentProfile}/${minTurns}轮内不可换)`;
      saveState();
      requestUiRefresh();
      return;
    }

    const maxTurns = Math.max(0, parseInt(state.aiRouter.maxTurnsSameProfile, 10) || 0);
    const hitMaxTurnsLimit =
      maxTurns > 0 &&
      state.aiRouter.turnsOnCurrentProfile >= maxTurns &&
      queueCandidates.length > 1;

    if (hitMaxTurnsLimit) {
      const ok = await triggerAiJudge({
        forceDifferentFromId: currentProf ? currentProf.id : '',
        triggerLabel: `满${maxTurns}轮强制换`,
      });
      if (ok) return;
    } else if (state.aiRouter.mode === 'replace_polling') {
      const ok = await triggerAiJudge({ triggerLabel: '每回合裁判' });
      if (ok) return;
    } else if (state.aiRouter.mode === 'every_n_turns') {
      const intervalN = Math.max(1, parseInt(state.aiRouter.judgeIntervalTurns, 10) || 3);
      if (state.aiRouter.turnsSinceLastJudge >= intervalN) {
        const ok = await triggerAiJudge({ triggerLabel: `每${intervalN}轮裁判` });
        if (ok) return;
      } else {
        uiState.statusBannerText =
          `⏳ 保持【${currentProf ? currentProf.name : ''}】· 距下次AI裁判还差 ${intervalN - state.aiRouter.turnsSinceLastJudge} 轮 (已连续 ${state.aiRouter.turnsOnCurrentProfile} 轮)`;
        saveState();
        requestUiRefresh();
        return;
      }
    }
  }

  const currentNode = state.queue[state.currentQueueIndex];
  const maxRepeat = Math.max(1, parseInt(currentNode.repeatCount, 10) || 1);

  if (state.currentStepInNode + 1 < maxRepeat) {
    state.currentStepInNode += 1;
    const prof = getProfileById(currentNode.profileId);
    uiState.statusBannerText = `保持【${prof ? prof.name : ''}】(${state.currentStepInNode + 1}/${maxRepeat}轮)`;
    saveState();
    requestUiRefresh();
    return;
  }

  const curPos = enabledIndexes.indexOf(state.currentQueueIndex);
  const isEndOfCycle = curPos === enabledIndexes.length - 1;

  if (isEndOfCycle && state.aiRouter.enabled && state.aiRouter.mode === 'after_cycle') {
    const ok = await triggerAiJudge({ triggerLabel: '队列周期末裁判' });
    if (ok) return;
  }

  const nextPos = (curPos + 1) % enabledIndexes.length;
  state.currentQueueIndex = enabledIndexes[nextPos];
  state.currentStepInNode = 0;

  const nextNode = state.queue[state.currentQueueIndex];
  const nextProf = getProfileById(nextNode.profileId);
  if (nextProf) {
    await applyProfileToTavern(
      nextProf,
      `轮询 #${nextPos + 1}/${enabledIndexes.length}步`,
    );
  }
  saveState();
  requestUiRefresh();
}
