/**
 * 酒馆 API 快照读取、反代方案预设扫描与无缝应用引擎
 * 支持 Custom / Vertex AI / Google AI Studio (MakerSuite) / OpenAI / Claude / DeepSeek / OpenRouter
 */

import { SOURCE_LABELS, SOURCE_MODEL_SELECTORS } from './constants.js';
import { getHostDocument, getSTContext, triggerNativeChange } from './context.js';
import {
  getActiveSecretForSource,
  getCachedSecretState,
  refreshTavernSecretState,
  rotateTavernSecretById,
  smartMatchSecretForApiConfig,
} from './secrets.js';

export function ensureOptionAndSelect(selectEl, val) {
  if (!selectEl || !val) return;
  const doc = getHostDocument();
  let exists = false;
  for (let i = 0; i < selectEl.options.length; i++) {
    if (selectEl.options[i].value === val) {
      exists = true;
      break;
    }
  }
  if (!exists) {
    const opt = doc.createElement('option');
    opt.value = val;
    opt.textContent = val;
    selectEl.appendChild(opt);
  }
  if (selectEl.value !== val) {
    selectEl.value = val;
    triggerNativeChange(selectEl);
  }
}

/**
 * 判断反代方案名是否为空或酒馆中/英文默认占位符（如「无」、None、---）
 */
export function isEmptyProxyPresetName(name) {
  const t = String(name || '').trim();
  if (!t) return true;
  const low = t.toLowerCase();
  return (
    /^[-—_]+$/.test(t) ||
    /^[-—]{2,}/.test(t) ||
    low === 'none' ||
    low === 'null' ||
    t === '无' ||
    t === '无反代' ||
    t === '不使用' ||
    t === '不使用反代'
  );
}

export function normalizeProxyPresetName(name) {
  const t = String(name || '').trim();
  return isEmptyProxyPresetName(t) ? '' : t;
}

/**
 * 扫描酒馆当前所有已配置的「反代方案预设」(#openai_proxy_preset / oai_settings.proxies)
 */
export function scanAvailableProxyPresetsFromTavern() {
  const doc = getHostDocument();
  const ctx = getSTContext();
  const oai = (ctx && (ctx.chatCompletionSettings || ctx.oai_settings)) || {};
  const list = [];
  const seen = new Set();

  if (Array.isArray(oai.proxies)) {
    oai.proxies.forEach((p) => {
      const name = normalizeProxyPresetName(p && p.name);
      if (name && !seen.has(name)) {
        seen.add(name);
        list.push({
          name,
          url: String(p.url || '').trim(),
          password: String(p.password || ''),
        });
      }
    });
  }

  const proxySel = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#openai_proxy_preset'));
  if (proxySel && proxySel.options) {
    for (let i = 0; i < proxySel.options.length; i++) {
      const opt = proxySel.options[i];
      const val = String(opt.value || '').trim();
      const txt = String(opt.textContent || '').trim();
      const name = normalizeProxyPresetName(val || txt);
      if (!name || seen.has(name)) {
        continue;
      }
      seen.add(name);
      list.push({ name, url: '', password: '' });
    }
  }
  return list;
}

/**
 * 在 #openai_proxy_preset 下拉框中精准选中目标反代方案并触发原生变更
 */
export function selectProxyPresetInDOM(selectEl, presetName) {
  if (!selectEl) return false;
  const doc = getHostDocument();
  const target = normalizeProxyPresetName(presetName);
  let matchedValue = null;

  if (selectEl.options) {
    for (let i = 0; i < selectEl.options.length; i++) {
      const opt = selectEl.options[i];
      const optVal = String(opt.value || '').trim();
      const optTxt = String(opt.textContent || '').trim();
      if (target === '') {
        if (isEmptyProxyPresetName(optVal) || isEmptyProxyPresetName(optTxt)) {
          matchedValue = opt.value;
          break;
        }
      } else if (optVal === target || optTxt === target) {
        matchedValue = opt.value;
        break;
      }
    }
  }

  if (matchedValue === null && target !== '') {
    const newOpt = doc.createElement('option');
    newOpt.value = target;
    newOpt.textContent = target;
    selectEl.appendChild(newOpt);
    matchedValue = target;
  }

  if (matchedValue !== null) {
    selectEl.value = matchedValue;
    triggerNativeChange(selectEl);
    return true;
  }
  return false;
}

export function readCurrentTavernApiSnapshot() {
  const doc = getHostDocument();
  const ctx = getSTContext();
  const oai = (ctx && (ctx.chatCompletionSettings || ctx.oai_settings)) || {};

  const sourceEl = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#chat_completion_source'));
  const source = String(
    (sourceEl && sourceEl.value) || oai.chat_completion_source || 'custom',
  ).trim();

  let sourceLabel = SOURCE_LABELS[source] || source;
  if (sourceEl && sourceEl.options && sourceEl.selectedIndex >= 0) {
    const optTxt = (sourceEl.options[sourceEl.selectedIndex].textContent || '').trim();
    if (optTxt) sourceLabel = optTxt;
  }

  let model = '';
  if (source === 'custom') {
    const customInput = /** @type {HTMLInputElement | null} */ (doc.querySelector('#custom_model_id'));
    const customSel = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#model_custom_select'));
    model = String(
      (customInput && customInput.value) ||
        (customSel && customSel.value) ||
        oai.custom_model_id ||
        oai.custom_model ||
        oai.openai_model ||
        '',
    ).trim();
  } else if (source === 'vertexai') {
    const vSel = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#model_vertexai_select'));
    model = String((vSel && vSel.value) || oai.vertexai_model || '').trim();
  } else {
    const sel = /** @type {HTMLSelectElement | null} */ (
      doc.querySelector(SOURCE_MODEL_SELECTORS[source] || '#model_custom_select')
    );
    const oaiKeyMap = {
      makersuite: 'google_model',
      openai: 'openai_model',
      claude: 'claude_model',
      deepseek: 'deepseek_model',
      openrouter: 'openrouter_model',
    };
    model = String((sel && sel.value) || oai[oaiKeyMap[source]] || '').trim();
  }

  const customUrlInput = /** @type {HTMLInputElement | null} */ (doc.querySelector('#custom_api_url_text'));
  const proxyPresetEl = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#openai_proxy_preset'));
  const reverseProxyInput = /** @type {HTMLInputElement | null} */ (doc.querySelector('#openai_reverse_proxy'));
  const proxyPassInput = /** @type {HTMLInputElement | null} */ (doc.querySelector('#openai_proxy_password'));

  let proxyPreset = '';
  let reverseProxy = '';
  let proxyPassword = '';

  if (source !== 'custom') {
    if (proxyPresetEl) {
      const rawVal = String(proxyPresetEl.value || '').trim();
      const selOpt =
        proxyPresetEl.options && proxyPresetEl.selectedIndex >= 0
          ? proxyPresetEl.options[proxyPresetEl.selectedIndex]
          : null;
      const optTxt = selOpt ? String(selOpt.textContent || '').trim() : '';
      proxyPreset = normalizeProxyPresetName(rawVal || optTxt);
    }
    if (!proxyPreset && oai.proxy_preset) {
      proxyPreset = normalizeProxyPresetName(oai.proxy_preset);
    }

    reverseProxy = String(
      (reverseProxyInput && reverseProxyInput.value !== undefined
        ? reverseProxyInput.value
        : oai.reverse_proxy) || '',
    ).trim();

    proxyPassword = String(
      (proxyPassInput && proxyPassInput.value !== undefined
        ? proxyPassInput.value
        : oai.proxy_password) || '',
    );

    if (proxyPreset && Array.isArray(oai.proxies)) {
      const matchedProxyObj = oai.proxies.find(
        (p) => p && String(p.name || '').trim() === proxyPreset,
      );
      if (matchedProxyObj) {
        if (!reverseProxy && matchedProxyObj.url) {
          reverseProxy = String(matchedProxyObj.url).trim();
        }
        if (!proxyPassword && matchedProxyObj.password) {
          proxyPassword = String(matchedProxyObj.password);
        }
      }
    }
  }

  const customUrl =
    source === 'custom'
      ? String((customUrlInput && customUrlInput.value) || oai.custom_url || '').trim()
      : reverseProxy;

  const vAuthEl = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#vertexai_auth_mode'));
  const vRegionEl = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#vertexai_region'));
  const vProjEl = /** @type {HTMLInputElement | null} */ (doc.querySelector('#vertexai_project_id'));

  const vertexAuthMode = String(
    (vAuthEl && vAuthEl.value) || oai.vertexai_auth_mode || 'express',
  ).trim();
  const vertexRegion = String(
    (vRegionEl && vRegionEl.value) || oai.vertexai_region || 'us-central1',
  ).trim();
  const vertexProjectId = String(
    (vProjEl && vProjEl.value) || oai.vertexai_project_id || '',
  ).trim();

  let activeSec = getActiveSecretForSource(source);
  const cachedSec = getCachedSecretState();
  if (source === 'vertexai' && !activeSec.secretId && vertexAuthMode === 'full') {
    const saList =
      cachedSec && Array.isArray(cachedSec.vertexai_service_account_json)
        ? cachedSec.vertexai_service_account_json
        : [];
    const activeSa = saList.find((x) => x && x.active) || saList[0];
    if (activeSa && activeSa.id) {
      activeSec = {
        secretId: String(activeSa.id),
        secretLabel: String(activeSa.label || activeSa.id.slice(0, 8)),
      };
    }
  }

  let shortHost = sourceLabel;
  if (source !== 'custom' && proxyPreset) {
    shortHost = `${sourceLabel}·${proxyPreset}`;
  } else if (source !== 'custom' && reverseProxy) {
    try {
      const u = new URL(reverseProxy);
      const h = u.hostname.replace(/^api\./i, '').split('.')[0];
      if (h) shortHost = `${sourceLabel}·${h}`;
    } catch (_) {}
  } else if (
    activeSec.secretLabel &&
    !/^\d{1,2}\/\d{1,2}\/\d{4}/.test(activeSec.secretLabel)
  ) {
    shortHost = activeSec.secretLabel.replace(/^ACM:\s*/i, '').trim() || shortHost;
  } else if (source === 'custom' && customUrl) {
    try {
      const u = new URL(customUrl);
      shortHost = u.hostname.replace(/^api\./i, '').split('.')[0] || sourceLabel;
    } catch (_) {}
  }
  const defaultName = `${shortHost || sourceLabel} / ${model || '默认模型'}`;

  return {
    source,
    sourceLabel,
    model,
    customUrl,
    proxyPreset,
    reverseProxy,
    proxyPassword,
    hasProxyConfig: true,
    vertexAuthMode,
    vertexRegion,
    vertexProjectId,
    secretId: activeSec.secretId,
    secretLabel: activeSec.secretLabel,
    defaultName,
  };
}

export async function applySavedApiConfigToTavern(apiCfg) {
  if (!apiCfg) return false;

  const doc = getHostDocument();
  const ctx = getSTContext();
  const oai = (ctx && (ctx.chatCompletionSettings || ctx.oai_settings)) || null;
  const targetSource = apiCfg.source || 'custom';
  const targetModel = String(apiCfg.model || '').trim();

  const cachedSec = getCachedSecretState();
  if (!cachedSec || Object.keys(cachedSec).length === 0) {
    await refreshTavernSecretState();
  }
  const matchedSec = smartMatchSecretForApiConfig(apiCfg);
  if (matchedSec) {
    apiCfg.secretId = matchedSec.id;
    apiCfg.secretLabel = matchedSec.label;
  }

  const availableProxies = scanAvailableProxyPresetsFromTavern();
  let effectiveProxyPreset =
    targetSource === 'custom' ? '' : normalizeProxyPresetName(apiCfg.proxyPreset);
  let effectiveReverseProxy = String(
    targetSource === 'custom'
      ? ''
      : apiCfg.reverseProxy !== undefined && apiCfg.reverseProxy !== ''
        ? apiCfg.reverseProxy
        : apiCfg.hasProxyConfig
          ? apiCfg.customUrl || ''
          : '',
  ).trim();
  let effectiveProxyPassword =
    apiCfg.proxyPassword !== undefined ? String(apiCfg.proxyPassword) : undefined;
  const shouldSyncProxy = Boolean(
    apiCfg.hasProxyConfig ||
      effectiveProxyPreset ||
      effectiveReverseProxy ||
      targetSource !== 'custom',
  );

  if (effectiveProxyPreset && availableProxies.length > 0) {
    const matchedP = availableProxies.find(
      (p) =>
        p.name === effectiveProxyPreset ||
        p.name.toLowerCase() === effectiveProxyPreset.toLowerCase(),
    );
    if (matchedP) {
      effectiveProxyPreset = matchedP.name;
      if (!effectiveReverseProxy && matchedP.url) {
        effectiveReverseProxy = matchedP.url;
      }
      if (!effectiveProxyPassword && matchedP.password) {
        effectiveProxyPassword = matchedP.password;
      }
    }
  } else if (!effectiveProxyPreset && effectiveReverseProxy && availableProxies.length > 0) {
    const cleanTargetUrl = effectiveReverseProxy.replace(/\/+$/, '').toLowerCase();
    const byUrl = availableProxies.find(
      (p) => p.url && p.url.replace(/\/+$/, '').toLowerCase() === cleanTargetUrl,
    );
    if (byUrl) {
      effectiveProxyPreset = byUrl.name;
      if (!effectiveProxyPassword && byUrl.password) {
        effectiveProxyPassword = byUrl.password;
      }
    }
  } else if (
    !apiCfg.hasProxyConfig &&
    !effectiveProxyPreset &&
    !effectiveReverseProxy &&
    targetSource !== 'custom' &&
    availableProxies.length > 0
  ) {
    const nameLower = String(apiCfg.name || '').toLowerCase();
    const secLower = String(apiCfg.secretLabel || '').toLowerCase();
    const smartProxy = availableProxies.find((p) => {
      const pLow = p.name.toLowerCase();
      return pLow.length >= 2 && (nameLower.includes(pLow) || secLower.includes(pLow));
    });
    if (smartProxy) {
      effectiveProxyPreset = smartProxy.name;
      effectiveReverseProxy = smartProxy.url || '';
      effectiveProxyPassword = smartProxy.password || '';
      apiCfg.proxyPreset = effectiveProxyPreset;
      apiCfg.reverseProxy = effectiveReverseProxy;
      apiCfg.proxyPassword = effectiveProxyPassword;
      apiCfg.hasProxyConfig = true;
    }
  }

  if (oai) {
    oai.chat_completion_source = targetSource;
    if (targetSource === 'custom') {
      if (apiCfg.customUrl) oai.custom_url = apiCfg.customUrl;
      if (targetModel) {
        oai.custom_model_id = targetModel;
        oai.custom_model = targetModel;
        oai.openai_model = targetModel;
      }
    } else if (targetSource === 'vertexai') {
      if (targetModel) oai.vertexai_model = targetModel;
      if (apiCfg.vertexAuthMode) oai.vertexai_auth_mode = apiCfg.vertexAuthMode;
      if (apiCfg.vertexRegion) oai.vertexai_region = apiCfg.vertexRegion;
      if (apiCfg.vertexProjectId !== undefined) oai.vertexai_project_id = apiCfg.vertexProjectId;
    } else if (targetSource === 'makersuite') {
      if (targetModel) oai.google_model = targetModel;
    } else if (targetSource === 'openai') {
      if (targetModel) oai.openai_model = targetModel;
    } else if (targetSource === 'claude') {
      if (targetModel) oai.claude_model = targetModel;
    } else if (targetSource === 'deepseek') {
      if (targetModel) oai.deepseek_model = targetModel;
    } else if (targetSource === 'openrouter') {
      if (targetModel) oai.openrouter_model = targetModel;
    }
  }

  // 1. 切换接口源 (#chat_completion_source)
  const sourceEl = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#chat_completion_source'));
  if (sourceEl && sourceEl.value !== targetSource) {
    sourceEl.value = targetSource;
    triggerNativeChange(sourceEl);
  }

  // 2. 同步切换反代方案预设 + 反代地址 + 密码
  if (targetSource !== 'custom' && shouldSyncProxy) {
    const proxyPresetEl = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#openai_proxy_preset'));
    if (effectiveProxyPreset) {
      if (oai) oai.proxy_preset = effectiveProxyPreset;
      if (proxyPresetEl) selectProxyPresetInDOM(proxyPresetEl, effectiveProxyPreset);
    } else if (apiCfg.hasProxyConfig) {
      if (oai) oai.proxy_preset = '';
      if (proxyPresetEl && proxyPresetEl.value !== '') {
        selectProxyPresetInDOM(proxyPresetEl, '');
      }
    }

    const revProxyEl = /** @type {HTMLInputElement | null} */ (doc.querySelector('#openai_reverse_proxy'));
    if (effectiveReverseProxy || apiCfg.hasProxyConfig) {
      if (oai) oai.reverse_proxy = effectiveReverseProxy;
      if (revProxyEl && (revProxyEl.value || '').trim() !== effectiveReverseProxy) {
        revProxyEl.value = effectiveReverseProxy;
        triggerNativeChange(revProxyEl);
      }
    }

    const revPassEl = /** @type {HTMLInputElement | null} */ (doc.querySelector('#openai_proxy_password'));
    if (effectiveProxyPassword !== undefined && (effectiveProxyPassword || apiCfg.hasProxyConfig)) {
      if (oai) oai.proxy_password = effectiveProxyPassword;
      if (revPassEl && revPassEl.value !== effectiveProxyPassword) {
        revPassEl.value = effectiveProxyPassword;
        triggerNativeChange(revPassEl);
      }
    }
  }

  // 3. 切换对应接口下的 URL、认证模式与模型
  if (targetSource === 'custom') {
    if (apiCfg.customUrl) {
      const urlEl = /** @type {HTMLInputElement | null} */ (doc.querySelector('#custom_api_url_text'));
      if (urlEl && (urlEl.value || '').trim() !== apiCfg.customUrl.trim()) {
        urlEl.value = apiCfg.customUrl.trim();
        triggerNativeChange(urlEl);
      }
    }
    if (targetModel) {
      const customInput = /** @type {HTMLInputElement | null} */ (
        doc.querySelector('#custom_model_id') ||
        doc.querySelector('input[name="custom_model_id"]')
      );
      if (customInput && (customInput.value || '').trim() !== targetModel) {
        customInput.value = targetModel;
        triggerNativeChange(customInput);
      }
      const customSel = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#model_custom_select'));
      if (customSel) ensureOptionAndSelect(customSel, targetModel);
    }
  } else if (targetSource === 'vertexai') {
    if (apiCfg.vertexAuthMode) {
      const authEl = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#vertexai_auth_mode'));
      if (authEl && authEl.value !== apiCfg.vertexAuthMode) {
        authEl.value = apiCfg.vertexAuthMode;
        triggerNativeChange(authEl);
      }
    }
    if (apiCfg.vertexRegion) {
      const regEl = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#vertexai_region'));
      if (regEl && regEl.value !== apiCfg.vertexRegion) {
        regEl.value = apiCfg.vertexRegion;
        triggerNativeChange(regEl);
      }
    }
    if (apiCfg.vertexProjectId !== undefined) {
      const projEl = /** @type {HTMLInputElement | null} */ (doc.querySelector('#vertexai_project_id'));
      if (projEl && projEl.value !== apiCfg.vertexProjectId) {
        projEl.value = apiCfg.vertexProjectId;
        triggerNativeChange(projEl);
      }
    }
    if (targetModel) {
      const vSel = /** @type {HTMLSelectElement | null} */ (doc.querySelector('#model_vertexai_select'));
      if (vSel) ensureOptionAndSelect(vSel, targetModel);
    }
  } else if (targetModel) {
    const sel = /** @type {HTMLSelectElement | null} */ (
      doc.querySelector(SOURCE_MODEL_SELECTORS[targetSource] || '')
    );
    if (sel) ensureOptionAndSelect(sel, targetModel);
  }

  // 4. 旋转对应接口下的 Secret Key
  if (apiCfg.secretId) {
    await rotateTavernSecretById(targetSource, apiCfg.secretId, apiCfg.secretLabel);
  }

  if (ctx && typeof ctx.saveSettingsDebounced === 'function') {
    ctx.saveSettingsDebounced();
  }

  return true;
}
