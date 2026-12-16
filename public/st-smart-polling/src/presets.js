/**
 * 对话补全预设 (Chat Completion) 与《预设条目状态管理》(entryStates) 兼容集成模块
 */

import { getHostDocument, getHostWindow, getJQuery, getSTContext } from './context.js';

export function getPresetManagerInfo() {
  try {
    const ctx = getSTContext();
    if (!ctx || typeof ctx.getPresetManager !== 'function') return null;
    const pm = ctx.getPresetManager('openai') || ctx.getPresetManager();
    return pm ? { presetManager: pm, context: ctx } : null;
  } catch (_) {
    return null;
  }
}

export function getCurrentActivePresetNameFromDOM() {
  const doc = getHostDocument();
  const sel = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#settings_preset_openai'));
  if (sel && sel.options && sel.selectedIndex >= 0) {
    const txt = (sel.options[sel.selectedIndex].textContent || '').trim();
    if (txt) return txt;
  }
  try {
    const info = getPresetManagerInfo();
    const selected =
      info &&
      info.presetManager &&
      typeof info.presetManager.getSelectedPresetName === 'function'
        ? info.presetManager.getSelectedPresetName()
        : '';
    if (selected) return String(selected).trim();
  } catch (_) {}
  return '';
}

export function scanAvailablePresetsFromDOM() {
  const doc = getHostDocument();
  const win = getHostWindow();
  const names = [];
  const seen = new Set();

  function add(n) {
    const c = String(n || '').trim();
    if (!c || seen.has(c)) return;
    seen.add(c);
    names.push(c);
  }

  const oaiSelect = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#settings_preset_openai'));
  if (oaiSelect && oaiSelect.options) {
    for (let i = 0; i < oaiSelect.options.length; i++) {
      add(oaiSelect.options[i].textContent || oaiSelect.options[i].value);
    }
  }

  try {
    if (win.openai_setting_names && typeof win.openai_setting_names === 'object') {
      Object.keys(win.openai_setting_names).forEach(add);
    } else {
      const info = getPresetManagerInfo();
      if (info && info.presetManager && typeof info.presetManager.getPresetList === 'function') {
        const listObj = info.presetManager.getPresetList();
        if (listObj && listObj.preset_names && typeof listObj.preset_names === 'object') {
          Object.keys(listObj.preset_names).forEach(add);
        }
      }
    }
  } catch (_) {}

  return names;
}

export function getPresetObjectByName(presetName) {
  const win = getHostWindow();
  const target = String(presetName || '').trim() || getCurrentActivePresetNameFromDOM();
  if (!target) return null;

  try {
    const info = getPresetManagerInfo();
    const pm = info && info.presetManager;
    if (pm) {
      if (typeof pm.getCompletionPresetByName === 'function') {
        const p = pm.getCompletionPresetByName(target);
        if (p) return p;
      }
      if (typeof pm.getPresetSettings === 'function') {
        const p2 = pm.getPresetSettings(target);
        if (p2) return p2;
      }
      if (typeof pm.getPresetList === 'function') {
        const listObj = pm.getPresetList();
        if (listObj && listObj.presets && listObj.preset_names) {
          const idx = listObj.preset_names[target];
          if (idx !== undefined && listObj.presets[idx]) {
            return listObj.presets[idx];
          }
        }
      }
    }
  } catch (_) {}

  try {
    if (win.openai_settings && win.openai_setting_names) {
      const idx = win.openai_setting_names[target];
      if (idx !== undefined && win.openai_settings[idx]) {
        return win.openai_settings[idx];
      }
    }
  } catch (_) {}

  return null;
}

export function getEntryStatesVersionsForPreset(presetName) {
  try {
    const presetObj = getPresetObjectByName(presetName);
    if (
      !presetObj ||
      !presetObj.extensions ||
      !presetObj.extensions.entryStates ||
      !Array.isArray(presetObj.extensions.entryStates.versions)
    ) {
      return { versions: [], currentVersion: null };
    }
    const es = presetObj.extensions.entryStates;
    const promptsArr = Array.isArray(presetObj.prompts) ? presetObj.prompts : [];
    const promptNameMap = {};
    promptsArr.forEach((pr) => {
      if (pr && pr.identifier && pr.name) {
        promptNameMap[pr.identifier] = String(pr.name).trim();
      }
    });

    const versions = es.versions
      .filter((v) => v && typeof v === 'object' && v.id && v.name)
      .map((v) => {
        const statesObj = v.states && typeof v.states === 'object' ? v.states : {};
        const total = Object.keys(statesObj).length;
        let enabled = 0;
        const enabledNames = [];
        for (const k in statesObj) {
          if (statesObj[k]) {
            enabled++;
            if (promptNameMap[k] && enabledNames.length < 6) {
              enabledNames.push(promptNameMap[k]);
            }
          }
        }
        return {
          id: String(v.id),
          name: String(v.name),
          enabledCount: enabled,
          totalCount: total,
          enabledEntryNames: enabledNames,
          states: statesObj,
          worldBindings: Array.isArray(v.worldBindings) ? v.worldBindings : undefined,
        };
      });

    return {
      versions,
      currentVersion: es.currentVersion || null,
    };
  } catch (_) {
    return { versions: [], currentVersion: null };
  }
}

export function updatePromptManagerDomInPlace(statesMap) {
  if (!statesMap || typeof statesMap !== 'object') return;
  const doc = getHostDocument();
  try {
    const listEl = doc.querySelector('#completion_prompt_manager_list');
    if (!listEl) return;
    const items = listEl.querySelectorAll('li[data-pm-identifier], .completion_prompt_manager_prompt');
    for (let i = 0; i < items.length; i++) {
      const li = items[i];
      const id = li.getAttribute('data-pm-identifier') || li.getAttribute('data-identifier');
      if (!id || !Object.prototype.hasOwnProperty.call(statesMap, id)) continue;
      const shouldEnable = Boolean(statesMap[id]);
      const toggleEl = /** @type {HTMLInputElement | HTMLElement | null} */ (
        li.querySelector('.prompt_manager_prompt_toggle, input[type="checkbox"]')
      );
      if (toggleEl) {
        if (toggleEl.tagName === 'INPUT') {
          /** @type {HTMLInputElement} */ (toggleEl).checked = shouldEnable;
        } else {
          toggleEl.classList.toggle('fa-toggle-on', shouldEnable);
          toggleEl.classList.toggle('fa-toggle-off', !shouldEnable);
          li.classList.toggle('prompt_manager_prompt_disabled', !shouldEnable);
          li.classList.toggle('completion_prompt_manager_prompt_disabled', !shouldEnable);
        }
      }
    }
  } catch (_) {}
}

export function applyWorldBindingsIfNeeded(worldNames) {
  if (!Array.isArray(worldNames)) return;
  const win = getHostWindow();
  const doc = getHostDocument();
  const $ = getJQuery();
  const saveWb =
    win.localStorage.getItem('preset-transfer-entry-states-save-world-bindings') !== 'false';
  if (!saveWb) return;

  try {
    const worldSelect = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#world_info'));
    if (!worldSelect) return;
    const availableMap = new Map();
    for (let i = 0; i < worldSelect.options.length; i++) {
      const opt = worldSelect.options[i];
      const name = (opt.textContent || '').trim();
      if (name) availableMap.set(name, opt.value);
    }
    const targetValues = [];
    worldNames.forEach((wName) => {
      const clean = String(wName || '').trim();
      if (availableMap.has(clean)) {
        targetValues.push(availableMap.get(clean));
      }
    });

    if ($ && typeof $(worldSelect).val === 'function') {
      $(worldSelect).val(targetValues).trigger('change');
    }
  } catch (_) {}
}

export async function applyEntryStateVersionToTavern(presetName, versionId, versionNameFallback) {
  if (!versionId && !versionNameFallback) return false;
  try {
    const resolvedPreset = String(presetName || '').trim() || getCurrentActivePresetNameFromDOM();
    if (!resolvedPreset) return false;

    const esData = getEntryStatesVersionsForPreset(resolvedPreset);
    const targetVer =
      esData.versions.find((v) => v.id === versionId) ||
      esData.versions.find((v) => versionNameFallback && v.name === versionNameFallback);

    if (!targetVer || !targetVer.states) return false;

    const presetData = getPresetObjectByName(resolvedPreset);
    if (!presetData) return false;

    const dummyId = 100001;
    if (!Array.isArray(presetData.prompt_order)) presetData.prompt_order = [];
    let charOrder = presetData.prompt_order.find((o) => Number(o.character_id) === dummyId);
    if (!charOrder) {
      charOrder = { character_id: dummyId, order: [] };
      presetData.prompt_order.push(charOrder);
    }

    charOrder.order.forEach((entry) => {
      if (!entry || !entry.identifier) return;
      entry.enabled = Object.prototype.hasOwnProperty.call(targetVer.states, entry.identifier)
        ? Boolean(targetVer.states[entry.identifier])
        : false;
    });

    if (!presetData.extensions) presetData.extensions = {};
    if (presetData.extensions.entryStates) {
      presetData.extensions.entryStates.currentVersion = targetVer.id;
    }

    const info = getPresetManagerInfo();
    const pm = info && info.presetManager;
    if (pm && typeof pm.savePreset === 'function') {
      await pm.savePreset(resolvedPreset, presetData, { skipUpdate: true });
    }

    const activePreset = getCurrentActivePresetNameFromDOM();
    if (activePreset === resolvedPreset) {
      if (pm && typeof pm.getPresetList === 'function') {
        const activeSettings = pm.getPresetList() && pm.getPresetList().settings;
        if (activeSettings && Array.isArray(activeSettings.prompt_order)) {
          const sOrder = activeSettings.prompt_order.find(
            (o) => Number(o.character_id) === dummyId,
          );
          if (sOrder && Array.isArray(sOrder.order)) {
            sOrder.order.forEach((entry) => {
              if (!entry || !entry.identifier) return;
              entry.enabled = Object.prototype.hasOwnProperty.call(
                targetVer.states,
                entry.identifier,
              )
                ? Boolean(targetVer.states[entry.identifier])
                : false;
            });
          }
        }
      }
      if (info && info.context && typeof info.context.saveSettingsDebounced === 'function') {
        info.context.saveSettingsDebounced();
      }
      updatePromptManagerDomInPlace(targetVer.states);
    }

    if (Array.isArray(targetVer.worldBindings)) {
      applyWorldBindingsIfNeeded(targetVer.worldBindings);
    }

    return true;
  } catch (e) {
    console.warn('[SmartPolling] 应用条目状态版本异常:', e);
    return false;
  }
}
