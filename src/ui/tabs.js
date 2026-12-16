/**
 * 5 个独立标签页高密度渲染器（指纹比对局部刷新）
 * - queue: 轮询队列
 * - profiles: 轮询方案
 * - api_lib: API 库
 * - ai_router: AI 裁判
 * - rules: 设置与同步
 */

import { buildLiveInjectionPreview } from '../ai-router.js';
import {
  DEFAULT_INJECT_RULES,
  DEFAULT_JUDGE_SCHEMES,
  DEFAULT_STATE,
  SOURCE_LABELS,
} from '../constants.js';
import {
  getCurrentActivePresetNameFromDOM,
  getEntryStatesVersionsForPreset,
  scanAvailablePresetsFromDOM,
} from '../presets.js';
import { smartMatchSecretForApiConfig } from '../secrets.js';
import {
  fingerprints,
  getProfileById,
  getSavedApiById,
  getState,
  getStateRev,
  syncActiveQueuePlanItems,
  uiState,
} from '../state.js';
import {
  normalizeProxyPresetName,
  readCurrentTavernApiSnapshot,
  scanAvailableProxyPresetsFromTavern,
} from '../tavern-api.js';
import { escapeHtml, formatShortUrlHost } from '../utils.js';

export function renderQueueTab(container) {
  const state = getState();
  const activePlan = syncActiveQueuePlanItems();
  const fp = [
    getStateRev(),
    state.activeQueuePlanId,
    state.queue.length,
    state.currentQueueIndex,
    state.currentStepInNode,
    state.pollingEnabled,
    state.presetOnlyMode,
    uiState.queueSortMode,
    uiState.inlinePromptMode,
  ].join('|');
  if (fingerprints.queueTab === fp && container.getAttribute('data-tab') === 'queue') return;
  fingerprints.queueTab = fp;
  container.setAttribute('data-tab', 'queue');

  let inlinePromptHtml = '';
  if (
    uiState.inlinePromptMode === 'new_queue_plan' ||
    uiState.inlinePromptMode === 'save_as_queue_plan' ||
    uiState.inlinePromptMode === 'rename_queue_plan'
  ) {
    const titleMap = {
      new_queue_plan: '新建队列：',
      save_as_queue_plan: '另存队列：',
      rename_queue_plan: '队列改名：',
    };
    inlinePromptHtml = `
      <div class="st-pr-inline-prompt">
        <span style="font-size:11px;color:var(--st-pr-quote);white-space:nowrap;">${titleMap[uiState.inlinePromptMode]}</span>
        <input type="text" id="st-pr-inline-prompt-input" class="st-pr-input" value="${escapeHtml(uiState.inlinePromptValue)}" style="flex:1;min-width:0;" />
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="confirm-inline-prompt">确定</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="cancel-inline-prompt">取消</button>
      </div>
    `;
  }

  const enabledCount = state.queue.filter((q) => q && q.enabled).length;
  const totalSteps = state.queue.length;
  const pinSvg =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"/></svg>';

  const nodesHtml = state.queue
    .map((node, idx) => {
      const prof = getProfileById(node.profileId);
      const savedApi = prof ? getSavedApiById(prof.savedApiId) : null;
      const effectivePreset = (prof && prof.presetName) || '保持当前预设';
      const effectiveState =
        prof && prof.entryStateVersionName ? ` · 状态:${prof.entryStateVersionName}` : '';
      const effectiveApi = state.presetOnlyMode
        ? '只轮询预设'
        : savedApi
          ? savedApi.name
          : '保持当前API';
      const isCurrent = idx === state.currentQueueIndex;

      if (uiState.queueSortMode) {
        return `
          <div class="st-pr-queue-item ${isCurrent ? 'st-pr-current-node' : ''}" data-queue-idx="${idx}">
            <div class="st-pr-queue-top">
              <span class="st-pr-drag-handle" data-drag-handle="true" data-idx="${idx}" title="按住上下拖动排序">☰</span>
              <span style="font-weight:700;font-family:monospace;color:var(--st-pr-quote);font-size:11.5px;flex-shrink:0;">#${idx + 1}</span>
              <span style="flex:1;min-width:0;font-weight:700;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml((prof && prof.name) || '未指定方案')}</span>
              <span style="font-size:10.5px;color:var(--st-pr-muted);flex-shrink:0;">${node.repeatCount}轮</span>
              <div style="display:inline-flex;align-items:center;gap:2px;flex-shrink:0;">
                <button class="st-pr-btn st-pr-btn-icon" data-action="move-up" data-idx="${idx}" title="上移">↑</button>
                <button class="st-pr-btn st-pr-btn-icon" data-action="move-down" data-idx="${idx}" title="下移">↓</button>
              </div>
            </div>
            <div class="st-pr-queue-meta-bar">
              <span>预设: <strong>${escapeHtml(effectivePreset + effectiveState)}</strong></span>
              <span style="opacity:0.45;">·</span>
              <span>API: <strong>${escapeHtml(effectiveApi)}</strong></span>
            </div>
          </div>
        `;
      }

      return `
        <div class="st-pr-queue-item ${isCurrent ? 'st-pr-current-node' : ''}" data-queue-idx="${idx}">
          <div class="st-pr-queue-top">
            <input type="checkbox" data-action="toggle-node" data-idx="${idx}" ${node.enabled ? 'checked' : ''} style="margin:0;flex-shrink:0;" />
            <span style="font-weight:700;font-family:monospace;color:var(--st-pr-quote);font-size:11.5px;flex-shrink:0;cursor:grab;" title="长按整行可拖动排序">#${idx + 1}</span>
            <select class="st-pr-select" data-action="change-node-profile" data-idx="${idx}" style="flex:1;min-width:0;font-weight:600;">
              ${state.profiles
                .map(
                  (p) =>
                    `<option value="${escapeHtml(p.id)}" ${p.id === node.profileId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`,
                )
                .join('')}
            </select>
            <div style="display:inline-flex;align-items:center;gap:2px;flex-shrink:0;">
              <input type="number" min="1" max="99" value="${node.repeatCount}" data-action="change-node-repeat" data-idx="${idx}" class="st-pr-input st-pr-repeat-input" style="width:28px;text-align:center;padding:3px 2px;font-weight:600;" />
              <span style="font-size:10.5px;color:var(--st-pr-quote);">轮</span>
            </div>
            <div style="display:inline-flex;align-items:center;gap:3px;flex-shrink:0;">
              <button class="st-pr-pin-btn ${isCurrent ? 'st-pr-pin-active' : 'st-pr-pin-inactive'}" data-action="start-here" data-idx="${idx}" title="${isCurrent ? '当前起点（绿色高亮）' : '设为起点并立即应用'}">${pinSvg}</button>
              <button class="st-pr-btn st-pr-btn-icon" data-action="delete-node" data-idx="${idx}" title="移除此步">✕</button>
            </div>
          </div>
          <div class="st-pr-queue-meta-bar" title="长按卡片可拖动排序 · 预设: ${escapeHtml(effectivePreset + effectiveState)} · API: ${escapeHtml(effectiveApi)}">
            <span>预设: <strong>${escapeHtml(effectivePreset + effectiveState)}</strong></span>
            <span style="opacity:0.45;">·</span>
            <span>API: <strong>${escapeHtml(effectiveApi)}</strong></span>
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="st-pr-section">
      <div class="st-pr-toolbar-row">
        <select id="st-pr-queue-plan-selector" class="st-pr-select" style="flex:1;min-width:0;font-weight:600;">
          ${state.queuePlans
            .map(
              (qp) =>
                `<option value="${escapeHtml(qp.id)}" ${qp.id === activePlan.id ? 'selected' : ''}>📋 ${escapeHtml(qp.name)} (${qp.items ? qp.items.length : 0}步)</option>`,
            )
            .join('')}
        </select>
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="prompt-new-queue-plan">+新建</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="prompt-save-as-queue-plan">另存</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="prompt-rename-queue-plan">改名</button>
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-danger" data-action="delete-queue-plan">删</button>
      </div>
      ${inlinePromptHtml}
    </div>

    <div class="st-pr-section">
      <div class="st-pr-toolbar-row" style="justify-content:space-between;margin-bottom:6px;">
        <div style="display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;">
          <span style="font-weight:700;font-size:11.5px;white-space:nowrap;">队列节点 (${enabledCount}/${totalSteps})</span>
          <label style="display:inline-flex;align-items:center;gap:3px;font-size:11px;font-weight:600;cursor:pointer;color:var(--st-pr-quote);user-select:none;white-space:nowrap;" title="勾选后一律使用当前API，只换预设不换API">
            <input type="checkbox" id="st-pr-chk-preset-only" ${state.presetOnlyMode ? 'checked' : ''} style="margin:0;" />
            只轮询预设
          </label>
        </div>
        <div style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0;">
          <button class="st-pr-btn st-pr-btn-sm ${uiState.queueSortMode ? 'st-pr-btn-primary' : ''}" id="st-pr-toggle-queue-sort" title="进入排序模式或长按卡片拖动">${uiState.queueSortMode ? '✓ 完成' : '⇅ 排序'}</button>
          <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" id="st-pr-add-queue-node">+ 添加步</button>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:5px;" id="st-pr-queue-list">
        ${nodesHtml || '<div style="text-align:center;padding:12px;color:var(--st-pr-quote);font-size:11px;">暂无节点，请点击右上角「+ 添加步」</div>'}
      </div>
    </div>

    <div class="st-pr-section" style="padding:6px 9px;">
      <div class="st-pr-row" style="justify-content:space-between;">
        <label style="display:inline-flex;align-items:center;gap:5px;font-size:11px;cursor:pointer;">
          <input type="checkbox" id="st-pr-chk-notify" ${state.notifyOnSwitch ? 'checked' : ''} style="margin:0;" />
          切换时轻提示
        </label>
        <label style="display:inline-flex;align-items:center;gap:5px;font-size:11px;cursor:pointer;">
          <input type="checkbox" id="st-pr-chk-failover" ${state.failoverEnabled ? 'checked' : ''} style="margin:0;" />
          报错自动切下一节点
        </label>
      </div>
    </div>
  `;
}

export function renderProfilesTab(container) {
  const state = getState();
  const currentProf = getProfileById(uiState.editingProfileId) || state.profiles[0] || null;
  if (currentProf && uiState.editingProfileId !== currentProf.id) {
    uiState.editingProfileId = currentProf.id;
  }

  const availablePresets = scanAvailablePresetsFromDOM();
  const activeTavernPreset = getCurrentActivePresetNameFromDOM();
  const targetPresetForEntryStates =
    (currentProf && currentProf.presetName) || activeTavernPreset || '';
  const entryStatesData = getEntryStatesVersionsForPreset(targetPresetForEntryStates);

  const fp = [
    getStateRev(),
    uiState.editingProfileId,
    state.savedApis.length,
    currentProf ? currentProf.savedApiId : '',
    currentProf ? currentProf.presetName : '',
    currentProf ? currentProf.entryStateVersionId : '',
    availablePresets.length,
    entryStatesData.versions.length,
    uiState.inlinePromptMode,
  ].join('|');
  if (fingerprints.profilesTab === fp && container.getAttribute('data-tab') === 'profiles') return;
  fingerprints.profilesTab = fp;
  container.setAttribute('data-tab', 'profiles');

  const allPresetChoices = Array.from(
    new Set(
      [currentProf ? currentProf.presetName : '', activeTavernPreset]
        .concat(availablePresets)
        .filter(Boolean),
    ),
  );

  let profSaveAsHtml = '';
  if (uiState.inlinePromptMode === 'save_as_profile') {
    profSaveAsHtml = `
      <div class="st-pr-inline-prompt" style="margin-bottom:6px;">
        <span style="font-size:11px;color:var(--st-pr-quote);white-space:nowrap;">方案另存：</span>
        <input type="text" id="st-pr-inline-prompt-input" class="st-pr-input" value="${escapeHtml(uiState.inlinePromptValue)}" style="flex:1;min-width:0;" />
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="confirm-inline-prompt">保存</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="cancel-inline-prompt">取消</button>
      </div>
    `;
  }

  const boundApiObj = currentProf ? getSavedApiById(currentProf.savedApiId) : null;
  const boundKeyInfo = boundApiObj
    ? boundApiObj.secretLabel
      ? `🔑 ${boundApiObj.secretLabel}`
      : '🔑 自动匹配密钥'
    : '保持当前API';

  container.innerHTML = currentProf
    ? `
    <div class="st-pr-section">
      <div class="st-pr-toolbar-row" style="margin-bottom:8px;">
        <select id="st-pr-profile-selector" class="st-pr-select" style="flex:1;min-width:0;font-weight:600;">
          ${state.profiles
            .map(
              (p) =>
                `<option value="${escapeHtml(p.id)}" ${p.id === currentProf.id ? 'selected' : ''}>📌 ${escapeHtml(p.name)}</option>`,
            )
            .join('')}
        </select>
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="create-profile">+新建</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="prompt-save-as-profile">另存</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="apply-profile-now" title="立即切换到此轮询方案测试">⚡测试</button>
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-danger" data-action="delete-profile">删</button>
      </div>
      ${profSaveAsHtml}

      <div class="st-pr-grid-2" style="margin-bottom:7px;">
        <div>
          <label class="st-pr-label">轮询方案名称</label>
          <input type="text" class="st-pr-input" data-prof-field="name" value="${escapeHtml(currentProf.name)}" />
        </div>
        <div>
          <div class="st-pr-row" style="margin-bottom:2px;">
            <label class="st-pr-label" style="margin:0;">绑定 API（${escapeHtml(boundKeyInfo)}）</label>
            <button class="st-pr-btn st-pr-btn-sm" data-action="jump-to-api-lib" style="padding:1px 5px;font-size:10px;">去API库</button>
          </div>
          <select class="st-pr-select" data-prof-field="savedApiId" style="font-weight:600;">
            <option value="" ${!currentProf.savedApiId ? 'selected' : ''}>-- 保持当前 API 不变 --</option>
            ${state.savedApis
              .map((a) => {
                const grpPrefix = a.group ? `[${a.group}] ` : '';
                return `<option value="${escapeHtml(a.id)}" ${a.id === currentProf.savedApiId ? 'selected' : ''}>⚡ ${escapeHtml(grpPrefix + a.name)}</option>`;
              })
              .join('')}
          </select>
        </div>
      </div>

      <div class="st-pr-grid-2" style="margin-bottom:7px;">
        <div>
          <div class="st-pr-row" style="margin-bottom:2px;">
            <label class="st-pr-label" style="margin:0;">关联对话补全预设</label>
            <button class="st-pr-btn st-pr-btn-sm" data-action="sync-current-tavern-preset" style="padding:1px 5px;font-size:10px;">读当前</button>
          </div>
          <select class="st-pr-select" data-prof-field="presetName">
            <option value="" ${!currentProf.presetName ? 'selected' : ''}>-- 保持当前预设 --</option>
            ${allPresetChoices
              .map(
                (pName) =>
                  `<option value="${escapeHtml(pName)}" ${pName === currentProf.presetName ? 'selected' : ''}>${escapeHtml(pName)}</option>`,
              )
              .join('')}
          </select>
        </div>

        <div>
          <div class="st-pr-row" style="margin-bottom:2px;">
            <label class="st-pr-label" style="margin:0;">条目状态版本 (${entryStatesData.versions.length}个)</label>
            <button class="st-pr-btn st-pr-btn-sm" data-action="open-external-entry-states-modal" style="padding:1px 5px;font-size:10px;" title="打开《预设条目状态管理》面板">管理状态</button>
          </div>
          <select class="st-pr-select" data-prof-field="entryStateVersionId">
            <option value="" ${!currentProf.entryStateVersionId ? 'selected' : ''}>-- 不切换条目状态版本 --</option>
            ${entryStatesData.versions
              .map((ver) => {
                const isSel =
                  ver.id === currentProf.entryStateVersionId ||
                  (!currentProf.entryStateVersionId && ver.name === currentProf.entryStateVersionName);
                return `<option value="${escapeHtml(ver.id)}" data-ver-name="${escapeHtml(ver.name)}" ${isSel ? 'selected' : ''}>🎛️ ${escapeHtml(ver.name)} (${ver.enabledCount}/${ver.totalCount})</option>`;
              })
              .join('')}
          </select>
        </div>
      </div>

      <div>
        <label class="st-pr-label">方案定位与文风特点（供 AI 裁判结合模型名、预设状态智能调度）</label>
        <input type="text" class="st-pr-input" data-prof-field="description" value="${escapeHtml(currentProf.description)}" placeholder="如：文笔细腻适合情感升温 / 逻辑强适合破局推进" />
      </div>
    </div>
    `
    : '';
}

export function renderApiLibTab(container) {
  const state = getState();
  const groups = Array.isArray(state.apiGroups) ? state.apiGroups : [];
  const activeGrp = uiState.activeApiGroup || '__ALL__';
  const activeMode = uiState.activeApiModeFilter || '__ALL__';

  const fp = [
    getStateRev(),
    activeGrp,
    activeMode,
    groups.join(','),
    state.savedApis.length,
    uiState.inlinePromptMode,
    uiState.inlinePromptTargetId,
  ].join('|');
  if (fingerprints.apiLibTab === fp && container.getAttribute('data-tab') === 'api_lib') return;
  fingerprints.apiLibTab = fp;
  container.setAttribute('data-tab', 'api_lib');

  const liveSnap = readCurrentTavernApiSnapshot();
  const availableProxies = scanAvailableProxyPresetsFromTavern();

  function getApiConnMode(item) {
    if (!item || item.source === 'custom') return 'custom';
    const cleanProxy = normalizeProxyPresetName(item.proxyPreset);
    if (cleanProxy || String(item.reverseProxy || '').trim()) return 'proxy';
    return 'direct';
  }

  const MODE_META = {
    proxy: { label: '反代', cls: 'st-pr-mode-proxy', dotCls: 'st-pr-dot-proxy' },
    direct: { label: '直连', cls: 'st-pr-mode-direct', dotCls: 'st-pr-dot-direct' },
    custom: { label: '自定义', cls: 'st-pr-mode-custom', dotCls: 'st-pr-dot-custom' },
  };

  const groupFilteredApis = state.savedApis.filter((item) => {
    const g = String(item.group || '').trim();
    if (activeGrp === '__ALL__') return true;
    if (activeGrp === '__UNGROUPED__') return !g || !groups.includes(g);
    return g === activeGrp;
  });

  const modeCounts = { proxy: 0, direct: 0, custom: 0 };
  groupFilteredApis.forEach((item) => {
    modeCounts[getApiConnMode(item)] += 1;
  });

  const filteredApis =
    activeMode === '__ALL__'
      ? groupFilteredApis
      : groupFilteredApis.filter((item) => getApiConnMode(item) === activeMode);

  const groupPillsHtml =
    `<button type="button" class="st-pr-group-pill ${activeGrp === '__ALL__' ? 'st-pr-group-active' : ''}" data-action="select-api-group" data-group="__ALL__">全部 (${state.savedApis.length})</button>` +
    groups
      .map((gName) => {
        const cnt = state.savedApis.filter((a) => a.group === gName).length;
        return `<button type="button" class="st-pr-group-pill ${activeGrp === gName ? 'st-pr-group-active' : ''}" data-action="select-api-group" data-group="${escapeHtml(gName)}">${escapeHtml(gName)} (${cnt})</button>`;
      })
      .join('') +
    `<button type="button" class="st-pr-group-pill ${activeGrp === '__UNGROUPED__' ? 'st-pr-group-active' : ''}" data-action="select-api-group" data-group="__UNGROUPED__">未分组</button>` +
    `<button type="button" class="st-pr-group-pill" data-action="prompt-add-api-group">+分组</button>` +
    (activeGrp !== '__ALL__' && activeGrp !== '__UNGROUPED__'
      ? `<button type="button" class="st-pr-group-pill" style="color:var(--st-pr-danger);" data-action="delete-api-group" data-group="${escapeHtml(activeGrp)}">删分组</button>`
      : '');

  const modeFilterBarHtml = `
    <div class="st-pr-mode-filter-bar">
      <button type="button" class="st-pr-mode-chip ${activeMode === '__ALL__' ? 'st-pr-mode-chip-active' : ''}" data-action="select-api-mode-filter" data-mode="__ALL__">全部类型 (${groupFilteredApis.length})</button>
      <button type="button" class="st-pr-mode-chip st-pr-chip-proxy ${activeMode === 'proxy' ? 'st-pr-mode-chip-active' : ''}" data-action="select-api-mode-filter" data-mode="proxy"><span class="st-pr-mode-dot st-pr-dot-proxy"></span>反代 (${modeCounts.proxy})</button>
      <button type="button" class="st-pr-mode-chip st-pr-chip-direct ${activeMode === 'direct' ? 'st-pr-mode-chip-active' : ''}" data-action="select-api-mode-filter" data-mode="direct"><span class="st-pr-mode-dot st-pr-dot-direct"></span>直连 (${modeCounts.direct})</button>
      <button type="button" class="st-pr-mode-chip st-pr-chip-custom ${activeMode === 'custom' ? 'st-pr-mode-chip-active' : ''}" data-action="select-api-mode-filter" data-mode="custom"><span class="st-pr-mode-dot st-pr-dot-custom"></span>自定义 (${modeCounts.custom})</button>
    </div>
  `;

  function buildProxySelectOptionsHtml(selectedPresetName) {
    const cleanSelected = normalizeProxyPresetName(selectedPresetName);
    const choices = availableProxies.slice();
    if (cleanSelected && !choices.some((p) => p.name === cleanSelected)) {
      choices.unshift({ name: cleanSelected, url: '', password: '' });
    }
    return (
      '<option value="">-- 不使用反代 / 官方直连 --</option>' +
      choices
        .map((p) => {
          const urlHint = p.url ? ` (${formatShortUrlHost(p.url)})` : '';
          return `<option value="${escapeHtml(p.name)}" data-proxy-url="${escapeHtml(p.url || '')}" ${p.name === cleanSelected ? 'selected' : ''}>🔀 ${escapeHtml(p.name + urlHint)}</option>`;
        })
        .join('')
    );
  }

  let apiInlinePromptHtml = '';
  if (
    uiState.inlinePromptMode === 'save_current_api' ||
    uiState.inlinePromptMode === 'rename_saved_api'
  ) {
    const editingApi =
      uiState.inlinePromptMode === 'rename_saved_api'
        ? getSavedApiById(uiState.inlinePromptTargetId)
        : null;
    const isCustomSrc =
      uiState.inlinePromptMode === 'save_current_api'
        ? liveSnap.source === 'custom'
        : !editingApi || editingApi.source === 'custom';
    const proxyRowHtml = isCustomSrc
      ? `
        <div style="display:flex;align-items:center;gap:5px;">
          <input type="text" id="st-pr-inline-prompt-proxy-url" class="st-pr-input" value="${escapeHtml(uiState.inlinePromptProxyUrl)}" placeholder="自定义 API URL (如 https://.../v1)" style="flex:1;min-width:0;font-family:monospace;font-size:11px;" />
        </div>
      `
      : `
        <div style="display:flex;align-items:center;gap:5px;">
          <select id="st-pr-inline-prompt-proxy-preset" class="st-pr-select" style="width:152px;flex-shrink:0;" title="绑定酒馆反代方案预设（切换 AI Studio / 官方源时自动同步切反代）">
            ${buildProxySelectOptionsHtml(uiState.inlinePromptProxyPreset)}
          </select>
          <input type="text" id="st-pr-inline-prompt-proxy-url" class="st-pr-input" value="${escapeHtml(uiState.inlinePromptProxyUrl)}" placeholder="反代 URL (留空则跟随反代方案或直连)" style="flex:1;min-width:0;font-family:monospace;font-size:11px;" />
        </div>
      `;
    apiInlinePromptHtml = `
      <div class="st-pr-inline-prompt" style="margin-bottom:7px;flex-direction:column;align-items:stretch;gap:5px;">
        <div style="display:flex;align-items:center;gap:5px;">
          <input type="text" id="st-pr-inline-prompt-input" class="st-pr-input" value="${escapeHtml(uiState.inlinePromptValue)}" placeholder="API方案名称" style="flex:1;min-width:0;" />
          <select id="st-pr-inline-prompt-group" class="st-pr-select" style="width:86px;flex-shrink:0;">
            <option value="">未分组</option>
            ${groups
              .map(
                (g) =>
                  `<option value="${escapeHtml(g)}" ${g === uiState.inlinePromptGroupValue ? 'selected' : ''}>${escapeHtml(g)}</option>`,
              )
              .join('')}
          </select>
          <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="confirm-inline-prompt">保存</button>
          <button class="st-pr-btn st-pr-btn-sm" data-action="cancel-inline-prompt">取消</button>
        </div>
        ${proxyRowHtml}
      </div>
    `;
  } else if (uiState.inlinePromptMode === 'add_api_group') {
    apiInlinePromptHtml = `
      <div class="st-pr-inline-prompt" style="margin-bottom:7px;">
        <span style="font-size:11px;color:var(--st-pr-quote);white-space:nowrap;">分组名：</span>
        <input type="text" id="st-pr-inline-prompt-input" class="st-pr-input" value="${escapeHtml(uiState.inlinePromptValue)}" placeholder="如：主力反代" style="flex:1;min-width:0;" />
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="confirm-inline-prompt">添加</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="cancel-inline-prompt">取消</button>
      </div>
    `;
  }

  const savedApiCardsHtml = filteredApis
    .map((apiItem) => {
      const matchedSec = smartMatchSecretForApiConfig(apiItem);
      const keyText = matchedSec
        ? matchedSec.label
        : apiItem.secretLabel
          ? apiItem.secretLabel
          : '';

      const connMode = getApiConnMode(apiItem);
      const modeInfo = MODE_META[connMode];
      const sourceBadge =
        SOURCE_LABELS[apiItem.source] || apiItem.sourceLabel || apiItem.source || '自定义';

      const cleanProxyPreset = normalizeProxyPresetName(apiItem.proxyPreset);
      let proxyOrHostBadge = '';
      if (connMode === 'custom') {
        if (apiItem.customUrl) {
          proxyOrHostBadge = `🌐 ${formatShortUrlHost(apiItem.customUrl)}`;
        }
      } else if (connMode === 'proxy') {
        if (cleanProxyPreset) {
          const pHost = apiItem.reverseProxy ? ` (${formatShortUrlHost(apiItem.reverseProxy)})` : '';
          proxyOrHostBadge = `🔀 ${cleanProxyPreset}${pHost}`;
        } else if (apiItem.reverseProxy) {
          proxyOrHostBadge = `🔀 ${formatShortUrlHost(apiItem.reverseProxy)}`;
        }
      } else if (apiItem.source === 'vertexai' && apiItem.vertexRegion) {
        proxyOrHostBadge = `🌐 ${apiItem.vertexRegion}`;
      }

      const metaTooltip = [
        modeInfo.label,
        connMode !== 'custom' ? sourceBadge : '',
        apiItem.model || '',
        keyText,
        proxyOrHostBadge,
      ]
        .filter(Boolean)
        .join(' | ');

      return `
        <div class="st-pr-api-card st-pr-card-mode-${connMode}">
          <div class="st-pr-api-card-head">
            <div class="st-pr-api-card-title-wrap">
              ${apiItem.group ? `<span class="st-pr-api-grp-tag">${escapeHtml(apiItem.group)}</span>` : ''}
              <span class="st-pr-api-card-title" title="${escapeHtml(apiItem.name)}">${escapeHtml(apiItem.name)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:3px;flex-shrink:0;">
              <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="switch-saved-api-now" data-api-id="${escapeHtml(apiItem.id)}" title="立即切换到此 API 方案（接口源+反代方案+密钥+模型同步切换）">切换</button>
              <button class="st-pr-btn st-pr-btn-sm" data-action="overwrite-saved-api" data-api-id="${escapeHtml(apiItem.id)}" title="用酒馆当前接口源+反代方案+Key+模型覆盖更新此项">更新</button>
              <button class="st-pr-btn st-pr-btn-sm" data-action="rename-saved-api" data-api-id="${escapeHtml(apiItem.id)}" title="修改名称、分组与地址配置">编辑</button>
              <button class="st-pr-btn st-pr-btn-sm st-pr-btn-danger" data-action="delete-saved-api" data-api-id="${escapeHtml(apiItem.id)}">删</button>
            </div>
          </div>
          <div class="st-pr-api-card-meta" title="${escapeHtml(metaTooltip)}">
            <span class="st-pr-mode-badge ${modeInfo.cls}">${modeInfo.label}</span>
            ${connMode !== 'custom' ? `<span class="st-pr-meta-item st-pr-meta-source">${escapeHtml(sourceBadge)}</span>` : ''}
            <span class="st-pr-meta-item" style="color:var(--st-pr-quote);font-weight:600;">🤖 ${escapeHtml(apiItem.model || '默认模型')}</span>
            ${keyText ? `<span class="st-pr-meta-item">🔑 ${escapeHtml(keyText)}</span>` : ''}
            ${proxyOrHostBadge ? `<span class="st-pr-meta-item">${escapeHtml(proxyOrHostBadge)}</span>` : ''}
          </div>
        </div>
      `;
    })
    .join('');

  const liveMode = getApiConnMode(liveSnap);
  const liveModeInfo = MODE_META[liveMode];
  const liveKeyTag = liveSnap.secretLabel ? ` · 🔑${liveSnap.secretLabel}` : '';
  const liveProxyTag =
    liveMode === 'custom'
      ? liveSnap.customUrl
        ? ` · 🌐${formatShortUrlHost(liveSnap.customUrl)}`
        : ''
      : liveSnap.proxyPreset
        ? ` · 🔀${liveSnap.proxyPreset}`
        : liveSnap.reverseProxy
          ? ` · 🔀${formatShortUrlHost(liveSnap.reverseProxy)}`
          : '';
  const liveSourceText = liveMode === 'custom' ? '' : ` ${liveSnap.sourceLabel}`;

  const emptyTip =
    activeMode !== '__ALL__'
      ? `当前筛选「${MODE_META[activeMode]?.label || activeMode}」下暂无匹配 API 方案，可点击「全部类型」查看全部`
      : '该分组下暂无 API 方案，点击上方「💾 保存当前 API」即可收录';

  container.innerHTML = `
    <div class="st-pr-section">
      <div class="st-pr-group-bar">${groupPillsHtml}</div>
      ${modeFilterBarHtml}

      <div class="st-pr-capture-bar">
        <div class="st-pr-capture-info">
          <div class="st-pr-capture-title">当前酒馆 API：${escapeHtml(liveSnap.model || '未选模型')}</div>
          <div class="st-pr-capture-sub" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:2px;">
            <span class="st-pr-mode-badge ${liveModeInfo.cls}">${liveModeInfo.label}</span>
            <span>${escapeHtml(`${liveSourceText}${liveProxyTag}${liveKeyTag}`.replace(/^\s*·\s*/, ''))}</span>
          </div>
        </div>
        <button type="button" class="st-pr-btn st-pr-btn-primary" data-action="prompt-save-current-api" style="padding:5px 10px;">
          💾 保存当前 API
        </button>
      </div>

      ${apiInlinePromptHtml}

      <div style="display:flex;flex-direction:column;gap:6px;max-height:410px;overflow-y:auto;">
        ${savedApiCardsHtml || `<div style="text-align:center;padding:14px;color:var(--st-pr-quote);font-size:11px;">${emptyTip}</div>`}
      </div>
    </div>
  `;
}

export function renderAiRouterTab(container) {
  const state = getState();
  const cfg = state.aiRouter;
  const schemes = Array.isArray(cfg.judgeSchemes) ? cfg.judgeSchemes : DEFAULT_JUDGE_SCHEMES;
  const activeScheme = schemes.find((s) => s.id === cfg.activeJudgeSchemeId) || schemes[0];

  const judgeModels = Array.from(
    new Set(
      []
        .concat(Array.isArray(cfg.availableModels) ? cfg.availableModels : [])
        .concat(cfg.model ? [cfg.model] : [])
        .filter(Boolean),
    ),
  );
  const logs = Array.isArray(cfg.decisionLogs) ? cfg.decisionLogs : [];

  const fp = [
    getStateRev(),
    cfg.enabled,
    cfg.activeJudgeSchemeId,
    cfg.apiUrl,
    cfg.model,
    cfg.mode,
    cfg.judgeIntervalTurns,
    cfg.minTurnsBeforeSwitch,
    cfg.maxTurnsSameProfile,
    cfg.turnsOnCurrentProfile,
    cfg.turnsSinceLastJudge,
    cfg.readCharCard,
    cfg.analyzeTextVitals,
    cfg.injectRulesExpanded,
    cfg.livePreviewExpanded,
    cfg.textFilterMode,
    cfg.extractContentTags,
    cfg.extractFallbackToClean,
    cfg.stripThinkTags,
    cfg.stripHtmlTags,
    cfg.perMessageCharLimit,
    cfg.headSampleRatio,
    cfg.dialogueLowThreshold,
    cfg.dialogueHighThreshold,
    cfg.dialogueMinChars,
    cfg.repetitionThreshold,
    cfg.ngramLength,
    cfg.charCardMaxChars,
    cfg.judgeHistoryCount,
    cfg.injectModelPrior,
    cfg.injectEntryStateNames,
    cfg.lowDialogueTemplate,
    cfg.highRepetitionTemplate,
    cfg.logsExpanded,
    logs.length,
    judgeModels.length,
    uiState.isPullingJudgeModels,
    uiState.isRoutingBusy,
    uiState.inlinePromptMode,
  ].join('|');
  if (fingerprints.aiRouterTab === fp && container.getAttribute('data-tab') === 'ai_router') return;
  fingerprints.aiRouterTab = fp;
  container.setAttribute('data-tab', 'ai_router');

  let schemeInlinePromptHtml = '';
  if (
    uiState.inlinePromptMode === 'save_as_judge_scheme' ||
    uiState.inlinePromptMode === 'rename_judge_scheme'
  ) {
    const labelTxt =
      uiState.inlinePromptMode === 'save_as_judge_scheme' ? '另存裁判：' : '裁判改名：';
    schemeInlinePromptHtml = `
      <div class="st-pr-inline-prompt">
        <span style="font-size:11px;color:var(--st-pr-quote);white-space:nowrap;">${labelTxt}</span>
        <input type="text" id="st-pr-inline-prompt-input" class="st-pr-input" value="${escapeHtml(uiState.inlinePromptValue)}" style="flex:1;min-width:0;" />
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="confirm-inline-prompt">保存</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="cancel-inline-prompt">取消</button>
      </div>
    `;
  }

  const filterMode = cfg.textFilterMode || DEFAULT_INJECT_RULES.textFilterMode;
  const injectRulesHtml = cfg.injectRulesExpanded
    ? `
      <div style="margin-top:6px;padding:7px 8px;border-radius:7px;background:var(--st-pr-card);border:1px solid var(--st-pr-border);display:flex;flex-direction:column;gap:6px;">
        <div class="st-pr-row">
          <span style="font-size:11px;font-weight:700;color:var(--st-pr-quote);">🔧 标签过滤与上下文首尾采样规则</span>
          <button class="st-pr-btn st-pr-btn-sm" data-action="reset-inject-rules" title="恢复所有注入规则与阈值为默认值">恢复默认</button>
        </div>
        <div class="st-pr-grid-2-keep">
          <div>
            <label class="st-pr-label">文本读取过滤模式</label>
            <select class="st-pr-select" data-ai-field="textFilterMode" style="font-weight:600;">
              <option value="extract" ${filterMode === 'extract' ? 'selected' : ''}>🎯 仅读取指定正文标签（推荐·无视状态栏）</option>
              <option value="strip" ${filterMode === 'strip' ? 'selected' : ''}>🧹 剔除指定干扰标签（黑名单模式）</option>
            </select>
          </div>
          <div style="display:flex;align-items:flex-end;padding-bottom:3px;">
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:10.5px;cursor:pointer;" title="当某条消息找不到白名单标签时，自动回退读取清理后的全文">
              <input type="checkbox" data-ai-field="extractFallbackToClean" ${cfg.extractFallbackToClean !== false ? 'checked' : ''} ${filterMode !== 'extract' ? 'disabled' : ''} style="margin:0;" />
              未命中标签时自动兜底读取
            </label>
          </div>
        </div>
        ${
          filterMode === 'extract'
            ? `
        <div>
          <label class="st-pr-label">🎯 仅读取的正文标签名（逗号分隔，匹配 &lt;标签&gt; / [标签] / 【标签】 或 /正则/gi）</label>
          <input type="text" class="st-pr-input" data-ai-field="extractContentTags" value="${escapeHtml(cfg.extractContentTags !== undefined ? cfg.extractContentTags : DEFAULT_INJECT_RULES.extractContentTags)}" placeholder="例如: content, story, main, 正文, 剧情" />
        </div>
        `
            : ''
        }
        <div>
          <label class="st-pr-label">${filterMode === 'extract' ? '🧹 嵌套/兜底剔除的干扰标签（如正文内部或兜底时的思维链）' : '🧹 剔除干扰标签名（思维链 / 状态栏等，逗号分隔或 /正则/gi）'}</label>
          <input type="text" class="st-pr-input" data-ai-field="stripThinkTags" value="${escapeHtml(cfg.stripThinkTags !== undefined ? cfg.stripThinkTags : DEFAULT_INJECT_RULES.stripThinkTags)}" placeholder="例如: think, thinking, 思考, 思维链 或 /<cot>[\\s\\S]*?<\\/cot>/gi" />
        </div>
        <div class="st-pr-grid-3">
          <div>
            <label class="st-pr-label">单条采样上限(字)</label>
            <input type="number" min="200" max="5000" step="50" class="st-pr-input" data-ai-field="perMessageCharLimit" value="${cfg.perMessageCharLimit || 900}" />
          </div>
          <div>
            <label class="st-pr-label">开头占比%(余下归结尾)</label>
            <input type="number" min="10" max="80" class="st-pr-input" data-ai-field="headSampleRatio" value="${cfg.headSampleRatio || 36}" title="如填 36 表示保留开头 36% + 结尾 64%" />
          </div>
          <div>
            <label class="st-pr-label">人设摘要字数上限</label>
            <input type="number" min="100" max="2000" step="50" class="st-pr-input" data-ai-field="charCardMaxChars" value="${cfg.charCardMaxChars || 450}" />
          </div>
        </div>

        <div style="border-top:1px dashed rgba(128,128,128,0.18);padding-top:5px;">
          <span style="font-size:11px;font-weight:700;color:var(--st-pr-quote);display:block;margin-bottom:4px;">📊 客观文风体征阈值自定义（{{chat_vitals}} 判定标准）</span>
          <div class="st-pr-grid-3" style="margin-bottom:5px;">
            <div>
              <label class="st-pr-label">低对白预警阈值(%)</label>
              <input type="number" min="0" max="90" class="st-pr-input" data-ai-field="dialogueLowThreshold" value="${cfg.dialogueLowThreshold ?? 15}" />
            </div>
            <div>
              <label class="st-pr-label">高对白提示阈值(%)</label>
              <input type="number" min="20" max="100" class="st-pr-input" data-ai-field="dialogueHighThreshold" value="${cfg.dialogueHighThreshold || 65}" />
            </div>
            <div>
              <label class="st-pr-label">低对白起测字数</label>
              <input type="number" min="50" max="2000" step="50" class="st-pr-input" data-ai-field="dialogueMinChars" value="${cfg.dialogueMinChars || 250}" />
            </div>
          </div>
          <div class="st-pr-grid-3">
            <div>
              <label class="st-pr-label">两轮复读预警阈值(%)</label>
              <input type="number" min="5" max="90" class="st-pr-input" data-ai-field="repetitionThreshold" value="${cfg.repetitionThreshold || 18}" />
            </div>
            <div>
              <label class="st-pr-label">复读词块长(N-gram)</label>
              <input type="number" min="3" max="10" class="st-pr-input" data-ai-field="ngramLength" value="${cfg.ngramLength || 5}" />
            </div>
            <div>
              <label class="st-pr-label">历史裁判记忆条数</label>
              <input type="number" min="0" max="8" class="st-pr-input" data-ai-field="judgeHistoryCount" value="${cfg.judgeHistoryCount ?? 2}" />
            </div>
          </div>
        </div>

        <div style="border-top:1px dashed rgba(128,128,128,0.18);padding-top:5px;display:flex;flex-direction:column;gap:4px;">
          <span style="font-size:11px;font-weight:700;color:var(--st-pr-quote);">✍️ 体征诊断注入话术模板（可用变量：{{ratio}}, {{min}}, {{max}}, {{phrases}}）</span>
          <div>
            <label class="st-pr-label">对白低于阈值时注入提示词：</label>
            <input type="text" class="st-pr-input" data-ai-field="lowDialogueTemplate" value="${escapeHtml(cfg.lowDialogueTemplate || DEFAULT_INJECT_RULES.lowDialogueTemplate)}" />
          </div>
          <div>
            <label class="st-pr-label">对白高于阈值时注入提示词：</label>
            <input type="text" class="st-pr-input" data-ai-field="highDialogueTemplate" value="${escapeHtml(cfg.highDialogueTemplate || DEFAULT_INJECT_RULES.highDialogueTemplate)}" />
          </div>
          <div>
            <label class="st-pr-label">复读率超标时注入提示词：</label>
            <input type="text" class="st-pr-input" data-ai-field="highRepetitionTemplate" value="${escapeHtml(cfg.highRepetitionTemplate || DEFAULT_INJECT_RULES.highRepetitionTemplate)}" />
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding-top:4px;border-top:1px dashed rgba(128,128,128,0.18);font-size:10.5px;">
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-ai-field="stripHtmlTags" ${cfg.stripHtmlTags !== false ? 'checked' : ''} style="margin:0;" />
            清理 HTML 标签
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-ai-field="injectModelPrior" ${cfg.injectModelPrior !== false ? 'checked' : ''} style="margin:0;" />
            注入模型家族先验特长
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-ai-field="injectEntryStateNames" ${cfg.injectEntryStateNames !== false ? 'checked' : ''} style="margin:0;" />
            注入预设开启条目名
          </label>
        </div>
      </div>
    `
    : '';

  const livePreviewHtml = cfg.livePreviewExpanded
    ? `
      <div style="margin-top:6px;padding:6px 8px;border-radius:7px;background:var(--st-pr-bg);border:1px solid var(--st-pr-border);">
        <div class="st-pr-row" style="margin-bottom:4px;">
          <span style="font-size:10.5px;font-weight:700;color:var(--st-pr-quote);">👁️ 当前各变量实时注入预览（所见即所得）</span>
          <button class="st-pr-btn st-pr-btn-sm" data-action="refresh-live-preview">🔄 刷新预览</button>
        </div>
        <textarea rows="6" class="st-pr-textarea" readonly style="font-size:10.5px;font-family:monospace;opacity:0.95;">${escapeHtml(buildLiveInjectionPreview())}</textarea>
      </div>
    `
    : '';

  const logsHtml = logs
    .map((item, i) => {
      const badgeHtml = item.sceneType
        ? `<span class="st-pr-api-grp-tag" style="margin-right:4px;">${escapeHtml(item.sceneType)}${item.pacingScore ? ` · ${item.pacingScore}分` : ''}</span>`
        : '';
      return `
        <div class="st-pr-log-item">
          <div class="st-pr-row" style="margin-bottom:3px;flex-wrap:wrap;gap:4px;">
            <span style="font-weight:700;color:var(--st-pr-quote);">#${i + 1} [${escapeHtml(item.time)}] ${escapeHtml(item.triggerType)}</span>
            <span style="font-weight:700;">${escapeHtml(item.fromProfile)} → ${escapeHtml(item.toProfile)} ${item.switched ? '✅已切' : '🔒保持'}</span>
          </div>
          <div style="margin-bottom:2px;">${badgeHtml}<strong>诊断：</strong>${escapeHtml(item.diagnosis)}</div>
          <div style="color:var(--st-pr-quote);"><strong>理由：</strong>${escapeHtml(item.reason)}</div>
          ${item.scoresText ? `<div style="font-size:10px;color:var(--st-pr-muted);margin-top:2px;">📊 候选评分：${escapeHtml(item.scoresText)}</div>` : ''}
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="st-pr-section">
      <div class="st-pr-row" style="margin-bottom:6px;">
        <label style="display:flex;align-items:center;gap:5px;font-weight:700;cursor:pointer;min-width:0;">
          <input type="checkbox" data-ai-field="enabled" ${cfg.enabled ? 'checked' : ''} style="margin:0;flex-shrink:0;" />
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">启用外置 AI 裁判（五维感知 · 仅在当前队列内调度）</span>
        </label>
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="test-ai-router" ${uiState.isRoutingBusy ? 'disabled' : ''}>
          ${uiState.isRoutingBusy ? '⏳ 诊断中' : '🧠 立即测试'}
        </button>
      </div>

      <div style="margin-bottom:6px;padding:6px 8px;border-radius:7px;background:var(--st-pr-bg);border:1px solid var(--st-pr-border);">
        <div class="st-pr-toolbar-row">
          <select id="st-pr-judge-scheme-selector" class="st-pr-select" style="flex:1;min-width:0;font-weight:600;">
            ${schemes
              .map(
                (sc) =>
                  `<option value="${escapeHtml(sc.id)}" ${sc.id === activeScheme.id ? 'selected' : ''}>⚖️ ${escapeHtml(sc.name)}</option>`,
              )
              .join('')}
          </select>
          <button class="st-pr-btn st-pr-btn-sm" data-action="prompt-save-as-judge-scheme">另存</button>
          <button class="st-pr-btn st-pr-btn-sm" data-action="prompt-rename-judge-scheme">改名</button>
          <button class="st-pr-btn st-pr-btn-sm st-pr-btn-danger" data-action="delete-judge-scheme">删</button>
        </div>
        ${schemeInlinePromptHtml}
      </div>

      <div style="margin-bottom:6px;padding:6px 8px;border-radius:7px;background:var(--st-pr-bg);border:1px solid var(--st-pr-border);">
        <div class="st-pr-grid-2-keep" style="margin-bottom:5px;">
          <div>
            <label class="st-pr-label">外置裁判 API 地址 (URL)</label>
            <input type="text" class="st-pr-input" data-ai-field="apiUrl" value="${escapeHtml(cfg.apiUrl)}" placeholder="https://api.example.com/v1" />
          </div>
          <div>
            <label class="st-pr-label">外置 API Key</label>
            <input type="password" class="st-pr-input" data-ai-field="apiKey" value="${escapeHtml(cfg.apiKey)}" placeholder="sk-..." />
          </div>
        </div>
        <div>
          <div class="st-pr-row" style="margin-bottom:3px;">
            <label class="st-pr-label" style="margin:0;">外置裁判模型（已拉取 ${judgeModels.length} 个）</label>
            <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="pull-ai-router-models" style="padding:2px 6px;font-size:10.5px;" ${uiState.isPullingJudgeModels ? 'disabled' : ''}>
              ${uiState.isPullingJudgeModels ? '⏳ 拉取中' : '🔄 拉取外置模型'}
            </button>
          </div>
          <div class="st-pr-grid-2-keep">
            <select class="st-pr-select" data-ai-field="model" style="font-weight:600;">
              <option value="" ${!cfg.model ? 'selected' : ''}>-- 选择裁判模型 --</option>
              ${judgeModels
                .map(
                  (m) =>
                    `<option value="${escapeHtml(m)}" ${m === cfg.model ? 'selected' : ''}>🤖 ${escapeHtml(m)}</option>`,
                )
                .join('')}
            </select>
            <input type="text" class="st-pr-input" data-ai-field="model" value="${escapeHtml(cfg.model)}" placeholder="或手填模型名" />
          </div>
        </div>
      </div>

      <div style="margin-bottom:6px;padding:6px 8px;border-radius:7px;background:var(--st-pr-bg);border:1px solid var(--st-pr-border);">
        <div class="st-pr-grid-2-keep" style="margin-bottom:6px;">
          <div>
            <label class="st-pr-label">裁判触发时机</label>
            <select class="st-pr-select" data-ai-field="mode" style="font-weight:600;">
              <option value="every_n_turns" ${cfg.mode === 'every_n_turns' ? 'selected' : ''}>⏱️ 每隔 N 轮自动裁判</option>
              <option value="replace_polling" ${cfg.mode === 'replace_polling' ? 'selected' : ''}>⚡ 每回合结束后裁判</option>
              <option value="after_cycle" ${cfg.mode === 'after_cycle' ? 'selected' : ''}>🔄 队列周期末裁判</option>
              <option value="manual_only" ${cfg.mode === 'manual_only' ? 'selected' : ''}>🖐️ 仅手动点击时裁判</option>
            </select>
          </div>
          <div>
            <label class="st-pr-label">上下文条数 & 温度</label>
            <div class="st-pr-row" style="gap:4px;">
              <input type="number" min="1" max="20" class="st-pr-input" data-ai-field="contextMessagesCount" value="${cfg.contextMessagesCount || 4}" title="读取最近几条对话" />
              <input type="number" step="0.05" min="0" max="1" class="st-pr-input" data-ai-field="temperature" value="${cfg.temperature}" title="采样温度" />
            </div>
          </div>
        </div>

        <div class="st-pr-grid-3">
          <div class="${cfg.mode !== 'every_n_turns' ? 'st-pr-field-disabled' : ''}">
            <label class="st-pr-label">间隔轮数</label>
            <input type="number" min="1" max="50" class="st-pr-input" data-ai-field="judgeIntervalTurns" value="${cfg.judgeIntervalTurns || 3}" ${cfg.mode !== 'every_n_turns' ? 'disabled' : ''} />
          </div>
          <div class="${cfg.mode === 'manual_only' ? 'st-pr-field-disabled' : ''}">
            <label class="st-pr-label">保底锁定轮数</label>
            <input type="number" min="1" max="50" class="st-pr-input" data-ai-field="minTurnsBeforeSwitch" value="${cfg.minTurnsBeforeSwitch || 1}" ${cfg.mode === 'manual_only' ? 'disabled' : ''} />
          </div>
          <div class="${cfg.mode === 'manual_only' ? 'st-pr-field-disabled' : ''}">
            <label class="st-pr-label">上限轮数(0不限)</label>
            <input type="number" min="0" max="99" class="st-pr-input" data-ai-field="maxTurnsSameProfile" value="${cfg.maxTurnsSameProfile || 0}" ${cfg.mode === 'manual_only' ? 'disabled' : ''} />
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-top:6px;padding-top:5px;border-top:1px dashed rgba(128,128,128,0.16);font-size:10.5px;">
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;color:var(--st-pr-text);" title="自动统计对白占比、字数趋势与句式复读率喂给裁判">
            <input type="checkbox" data-ai-field="analyzeTextVitals" ${cfg.analyzeTextVitals !== false ? 'checked' : ''} style="margin:0;" />
            注入客观文风体征
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;color:var(--st-pr-text);" title="自动提取当前角色性格与场景设定供裁判防OOC参考">
            <input type="checkbox" data-ai-field="readCharCard" ${cfg.readCharCard !== false ? 'checked' : ''} style="margin:0;" />
            读取人设与场景摘要
          </label>
          <span style="color:var(--st-pr-quote);">已连用 <strong>${cfg.turnsOnCurrentProfile || 0}</strong> 轮 · 距上次 <strong>${cfg.turnsSinceLastJudge || 0}</strong> 轮</span>
        </div>

        <div class="st-pr-toolbar-row" style="margin-top:6px;">
          <div class="st-pr-collapse-bar" data-action="toggle-inject-rules" style="flex:1;min-width:0;">
            <span>⚙️ 注入规则与阈值自定义（思维链 / 对白&lt;${cfg.dialogueLowThreshold ?? 15}% / 采样） ${cfg.injectRulesExpanded ? '▲' : '▼'}</span>
          </div>
          <button class="st-pr-btn st-pr-btn-sm" data-action="toggle-live-preview">${cfg.livePreviewExpanded ? '🙈 收起预览' : '👁️ 预览注入'}</button>
        </div>
        ${injectRulesHtml}
        ${livePreviewHtml}
      </div>

      <div style="margin-bottom:6px;">
        <label class="st-pr-label">裁判提示词（变量：{{candidates}}, {{chat_vitals}}, {{char_summary}}, {{judge_history}}, {{chat_history}}）</label>
        <textarea rows="3" class="st-pr-textarea" data-ai-field="systemPrompt">${escapeHtml(cfg.systemPrompt)}</textarea>
      </div>

      <div>
        <div class="st-pr-toolbar-row">
          <div class="st-pr-collapse-bar" data-action="toggle-judge-logs" style="flex:1;min-width:0;">
            <span>决策日志（最近 ${logs.length}/10 次判定结果） ${cfg.logsExpanded ? '▲' : '▼'}</span>
          </div>
          ${logs.length > 0 ? '<button class="st-pr-btn st-pr-btn-sm st-pr-btn-danger" data-action="clear-judge-logs">清空</button>' : ''}
        </div>
        ${
          cfg.logsExpanded
            ? `
          <div style="display:flex;flex-direction:column;gap:5px;max-height:220px;overflow-y:auto;margin-top:6px;">
            ${logsHtml || '<div style="text-align:center;padding:10px;color:var(--st-pr-quote);font-size:11px;">暂无 AI 裁判判定记录</div>'}
          </div>
        `
            : ''
        }
      </div>
    </div>
  `;
}

export function renderRulesAndBackupTab(container) {
  const state = getState();
  const fb = state.floatingBall || DEFAULT_STATE.floatingBall;
  const fp = [
    getStateRev(),
    fb.enabled,
    fb.size,
    fb.opacity,
    Boolean(fb.customImage),
    uiState.syncStatusText,
    (state.keywordRules || []).length,
  ].join('|');
  if (fingerprints.rulesTab === fp && container.getAttribute('data-tab') === 'rules') return;
  fingerprints.rulesTab = fp;
  container.setAttribute('data-tab', 'rules');

  const rulesHtml = (state.keywordRules || [])
    .map(
      (r, idx) => `
      <div class="st-pr-toolbar-row" style="padding:4px 6px;border:1px solid var(--st-pr-border);border-radius:6px;background:var(--st-pr-bg);">
        <input type="checkbox" data-action="toggle-kw-rule" data-idx="${idx}" ${r.enabled ? 'checked' : ''} style="margin:0;flex-shrink:0;" />
        <input type="text" class="st-pr-input" data-action="edit-kw-pattern" data-idx="${idx}" value="${escapeHtml(r.pattern)}" placeholder="关键词，如：战斗|拔剑" style="flex:1;min-width:0;" />
        <select class="st-pr-select" data-action="edit-kw-target" data-idx="${idx}" style="width:120px;flex-shrink:0;">
          ${state.profiles
            .map(
              (p) =>
                `<option value="${escapeHtml(p.id)}" ${p.id === r.targetProfileId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`,
            )
            .join('')}
        </select>
        <button class="st-pr-btn st-pr-btn-icon" data-action="delete-kw-rule" data-idx="${idx}">✕</button>
      </div>
    `,
    )
    .join('');

  container.innerHTML = `
    <div class="st-pr-section">
      <div class="st-pr-row" style="margin-bottom:6px;">
        <label style="display:flex;align-items:center;gap:5px;font-weight:700;cursor:pointer;">
          <input type="checkbox" data-fb-field="enabled" ${fb.enabled ? 'checked' : ''} style="margin:0;" />
          启用边缘半隐藏吸附悬浮球（单击开关面板 · 双击启停轮询）
        </label>
      </div>
      <div class="st-pr-grid-2-keep" style="margin-bottom:6px;">
        <div>
          <label class="st-pr-label">悬浮球尺寸: ${fb.size}px</label>
          <input type="range" min="30" max="76" step="2" value="${fb.size}" data-fb-field="size" style="width:100%;" />
        </div>
        <div>
          <label class="st-pr-label">不透明度: ${Math.round((fb.opacity || 0.92) * 100)}%</label>
          <input type="range" min="0.25" max="1" step="0.05" value="${fb.opacity}" data-fb-field="opacity" style="width:100%;" />
        </div>
      </div>
      <div class="st-pr-toolbar-row">
        <input type="text" class="st-pr-input" data-fb-field="customImage" value="${escapeHtml(fb.customImage)}" placeholder="自定义图标 URL 或右侧上传" style="flex:1;min-width:0;" />
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="upload-ball-image">🖼️ 上传</button>
        ${fb.customImage ? '<button class="st-pr-btn st-pr-btn-sm st-pr-btn-danger" data-action="clear-ball-image">默认</button>' : ''}
      </div>
    </div>

    <div class="st-pr-section">
      <div class="st-pr-row" style="margin-bottom:4px;">
        <span style="font-weight:700;">🔄 TT酒馆数据转移同步 & 备份</span>
      </div>
      <div style="font-size:10.5px;color:var(--st-pr-quote);margin-bottom:6px;line-height:1.4;">
        ${escapeHtml(uiState.syncStatusText)}
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;">
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="sync-to-tavern-settings-now">💾 写入酒馆设置</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="export-config">📤 导出备份</button>
        <button class="st-pr-btn st-pr-btn-sm" data-action="import-config">📂 导入备份</button>
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-danger" data-action="reset-config">重置</button>
      </div>
    </div>

    <div class="st-pr-section">
      <div class="st-pr-row" style="margin-bottom:6px;">
        <span style="font-weight:700;">情境关键词直达规则</span>
        <button class="st-pr-btn st-pr-btn-sm st-pr-btn-primary" data-action="add-kw-rule">+ 新增规则</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:5px;">
        ${rulesHtml || '<div style="font-size:11px;color:var(--st-pr-quote);">当对话出现指定关键词时，直接切入对应方案。</div>'}
      </div>
    </div>
  `;
}
