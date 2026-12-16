/**
 * 酒馆多密钥 (Secrets) 精准读取、智能匹配与同步旋转引擎
 */

import { SOURCE_KEY_INPUT_SELECTORS } from './constants.js';
import { getHostDocument, getHostWindow, getSTContext, getTavernRequestHeaders } from './context.js';
import { cloneDeep } from './utils.js';

let cachedSecretState = {};
let cachedSecretsMod = null;
let secretsModLoadAttempted = false;

export function getCachedSecretState() {
  return cachedSecretState;
}

export function getSecretKeyNameForSource(source) {
  const map = {
    custom: 'api_key_custom',
    vertexai: 'api_key_vertexai',
    makersuite: 'api_key_makersuite',
    openai: 'api_key_openai',
    claude: 'api_key_claude',
    deepseek: 'api_key_deepseek',
    openrouter: 'api_key_openrouter',
    mistralai: 'api_key_mistralai',
    cohere: 'api_key_cohere',
    perplexity: 'api_key_perplexity',
    groq: 'api_key_groq',
    xai: 'api_key_xai',
    moonshot: 'api_key_moonshot',
  };
  return map[source] || `api_key_${source || 'custom'}`;
}

async function getSecretsModule() {
  if (cachedSecretsMod) return cachedSecretsMod;
  if (secretsModLoadAttempted) return null;
  secretsModLoadAttempted = true;

  const win = getHostWindow();
  // 优先直接以绝对路径导入（TauriTavern 与 SillyTavern 通用）
  const origin = win.location && win.location.origin ? win.location.origin : '';
  const candidates = [];
  if (origin && origin !== 'null') {
    candidates.push(`${origin}/scripts/secrets.js`);
  }
  candidates.push('/scripts/secrets.js');

  for (let i = 0; i < candidates.length; i++) {
    try {
      const mod = await import(/* @vite-ignore */ candidates[i]);
      if (mod && (typeof mod.readSecretState === 'function' || mod.secret_state)) {
        cachedSecretsMod = mod;
        return cachedSecretsMod;
      }
    } catch (_) {}
  }
  return null;
}

export function extractKeyLabelFromDomPlaceholder(source) {
  const doc = getHostDocument();
  try {
    const sel = SOURCE_KEY_INPUT_SELECTORS[source || 'custom'] || '#api_key_custom';
    const inputEl = doc.querySelector(sel);
    if (!inputEl) return '';
    const ph = String(inputEl.getAttribute('placeholder') || inputEl.placeholder || '').trim();
    const match = ph.match(/[(（]([^)）]+)[)）]\s*$/);
    if (match && match[1]) {
      return match[1].trim();
    }
  } catch (_) {}
  return '';
}

export async function refreshTavernSecretState() {
  const win = getHostWindow();
  try {
    const mod = await getSecretsModule();
    if (mod && typeof mod.readSecretState === 'function') {
      await mod.readSecretState();
      if (mod.secret_state && typeof mod.secret_state === 'object') {
        cachedSecretState = cloneDeep(mod.secret_state);
        return cachedSecretState;
      }
    }
  } catch (_) {}

  try {
    const res = await win.fetch('/api/secrets/read', {
      method: 'POST',
      headers: Object.assign({}, getTavernRequestHeaders(), {
        'Content-Type': 'application/json',
      }),
    });
    if (res && res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object') {
        cachedSecretState = data;
        return cachedSecretState;
      }
    }
  } catch (_) {}

  try {
    const ctx = getSTContext();
    const fallback = win.secret_state || (ctx && ctx.secret_state);
    if (fallback && typeof fallback === 'object') {
      cachedSecretState = cloneDeep(fallback);
    }
  } catch (_) {}

  return cachedSecretState;
}

export function getSavedSecretListForSource(source) {
  const win = getHostWindow();
  const keyField = getSecretKeyNameForSource(source || 'custom');
  const secState =
    cachedSecretState && Object.keys(cachedSecretState).length > 0
      ? cachedSecretState
      : win.secret_state || {};
  const list = secState ? secState[keyField] : null;
  if (Array.isArray(list)) {
    return list
      .filter((item) => item && item.id)
      .map((item) => ({
        id: String(item.id),
        label: String(item.label || item.id.slice(0, 8)),
        active: Boolean(item.active),
      }));
  }
  return [];
}

export function getActiveSecretForSource(source) {
  const list = getSavedSecretListForSource(source);
  const domLabel = extractKeyLabelFromDomPlaceholder(source);

  const activeItem = list.find((item) => item.active);
  if (activeItem) {
    return {
      secretId: activeItem.id,
      secretLabel: activeItem.label || domLabel,
    };
  }

  if (domLabel && list.length > 0) {
    const byDom = list.find(
      (item) => item.label === domLabel || item.label.includes(domLabel),
    );
    if (byDom) {
      return { secretId: byDom.id, secretLabel: byDom.label };
    }
  }

  if (list.length > 0) {
    return { secretId: list[0].id, secretLabel: list[0].label };
  }
  return { secretId: '', secretLabel: domLabel || '' };
}

export function smartMatchSecretForApiConfig(apiCfg) {
  const targetSource = (apiCfg && apiCfg.source) || 'custom';
  const secList = getSavedSecretListForSource(targetSource);
  if (!secList || secList.length === 0) return null;

  if (apiCfg.secretId) {
    const exactId = secList.find((s) => s.id === apiCfg.secretId);
    if (exactId) return exactId;
  }

  if (apiCfg.secretLabel) {
    const exactLbl = secList.find((s) => s.label === apiCfg.secretLabel);
    if (exactLbl) return exactLbl;
  }

  const rawPrefix = String((apiCfg && apiCfg.name) || '')
    .split('/')[0]
    .trim()
    .toLowerCase();
  const coreToken = rawPrefix
    .replace(/^acm:\s*/i, '')
    .replace(/api$/i, '')
    .trim();

  let hostToken = '';
  if (apiCfg && apiCfg.customUrl) {
    try {
      const u = new URL(apiCfg.customUrl);
      hostToken = u.hostname
        .replace(/^api\./i, '')
        .split('.')[0]
        .replace(/api$/i, '')
        .toLowerCase();
    } catch (_) {}
  }

  const tokens = [rawPrefix, coreToken, hostToken].filter((t) => t && t.length >= 2);

  for (let i = 0; i < secList.length; i++) {
    const sec = secList[i];
    const cleanLbl = String(sec.label || '')
      .toLowerCase()
      .replace(/^acm:\s*/i, '')
      .trim();
    if (!cleanLbl) continue;
    for (let j = 0; j < tokens.length; j++) {
      const tk = tokens[j];
      if (cleanLbl.includes(tk) || tk.includes(cleanLbl)) {
        return sec;
      }
    }
  }
  return null;
}

export async function rotateTavernSecretById(source, targetSecretId, targetSecretLabel) {
  if (!targetSecretId) return false;
  const win = getHostWindow();
  const doc = getHostDocument();
  const keyField = getSecretKeyNameForSource(source || 'custom');

  let rotatedViaModule = false;
  try {
    const mod = await getSecretsModule();
    if (mod) {
      if (typeof mod.rotateSecret === 'function') {
        await mod.rotateSecret(keyField, targetSecretId);
        rotatedViaModule = true;
      }
      if (!rotatedViaModule) {
        await win.fetch('/api/secrets/rotate', {
          method: 'POST',
          headers: Object.assign({}, getTavernRequestHeaders(), {
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({
            key: keyField,
            id: targetSecretId,
          }),
        });
        rotatedViaModule = true;
      }
      if (typeof mod.readSecretState === 'function') {
        await mod.readSecretState();
      }
      if (typeof mod.updateSecretDisplay === 'function') {
        mod.updateSecretDisplay();
      }
      if (mod.secret_state) {
        cachedSecretState = cloneDeep(mod.secret_state);
      }
    }
  } catch (_) {}

  if (!rotatedViaModule) {
    try {
      await win.fetch('/api/secrets/rotate', {
        method: 'POST',
        headers: Object.assign({}, getTavernRequestHeaders(), {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          key: keyField,
          id: targetSecretId,
        }),
      });
    } catch (_) {}
  }

  let finalLabel = targetSecretLabel || '';
  if (cachedSecretState && Array.isArray(cachedSecretState[keyField])) {
    cachedSecretState[keyField].forEach((item) => {
      if (item && item.id) {
        item.active = item.id === targetSecretId;
        if (item.active && item.label) {
          finalLabel = item.label;
        }
      }
    });
  }

  if (finalLabel) {
    try {
      const inputSel = SOURCE_KEY_INPUT_SELECTORS[source || 'custom'] || '#api_key_custom';
      const keyInput = doc.querySelector(inputSel);
      if (keyInput) {
        keyInput.setAttribute('placeholder', `密钥已保存 (${finalLabel})`);
      }
    } catch (_) {}
  }

  return true;
}
