/**
 * 智能轮询 (Smart Polling) — SillyTavern / TauriTavern 原生第三方扩展入口
 *
 * 特性：
 * - 零构建原生 ES Modules，直接支持 GitHub URL 一键安装与 git pull 自动更新
 * - 无感继承旧版《智能轮询 v1.6 ~ v2.7/v2.8》（酒馆助手脚本）全部数据（settings.json + localStorage + 全局变量）
 * - 原生集成扩展设置抽屉 (#extensions_settings2)、魔法棒菜单 (#extensionsMenu)、边缘吸附悬浮球与斜杠命令
 * - 自动检测并清理同屏旧脚本残留，防止重复挂载与事件双触发
 */

import { SCRIPT_ID, VERSION } from './src/constants.js';
import {
  getHostDocument,
  getHostWindow,
  getJQuery,
  getSTContext,
  getTavernEventTypes,
  showToast,
} from './src/context.js';
import {
  advancePollingTurn,
  registerUiRefreshHook,
  stepToNextQueueNode,
  togglePollingDirect,
  triggerAiJudge,
} from './src/polling.js';
import { refreshTavernSecretState } from './src/secrets.js';
import {
  cancelPendingSaveTimer,
  getState,
  hydrateFromTavernSettingsAfterReady,
  onStateChange,
  resetAllFingerprints,
  uiState,
} from './src/state.js';
import {
  mountExtensionDrawer,
  mountWandMenuEntry,
  syncExtensionDrawerInPlace,
  unmountDrawerAndMenuEntries,
} from './src/ui/drawer.js';
import {
  mountFloatingBallDOM,
  syncFloatingBallInPlace,
  unmountFloatingBallDOM,
} from './src/ui/floating-ball.js';
import {
  mountPanelDOM,
  renderActiveTabIfNeeded,
  syncHeaderAndBadgesInPlace,
  togglePanel,
  unmountPanelDOM,
} from './src/ui/panel.js';
import { applyPanelThemeAttr } from './src/ui/theme.js';

/** @type {Array<() => void>} */
const runtimeCleanupFns = [];
let initialized = false;
let lastHandledMessageStamp = 0;
let lastFailoverStamp = 0;

/**
 * 确保样式表已加载（SillyTavern 通常按 manifest.json 自动加载 style.css；此函数作为兜底保障）
 */
function ensureStylesheetLoaded() {
  const doc = getHostDocument();
  const cssUrl = new URL('./style.css', import.meta.url).href;

  // 若旧脚本注入了 inline <style>，清除以避免重复规则
  const legacyStyle = doc.getElementById(`${SCRIPT_ID}-styles`);
  if (legacyStyle) legacyStyle.remove();

  const existingLink = Array.from(doc.querySelectorAll('link[rel="stylesheet"]')).find(
    (link) =>
      link.href &&
      (link.href === cssUrl || link.href.split('?')[0] === cssUrl.split('?')[0]),
  );
  if (existingLink || doc.getElementById('st-pr-ext-stylesheet')) return;

  const link = doc.createElement('link');
  link.id = 'st-pr-ext-stylesheet';
  link.rel = 'stylesheet';
  link.href = cssUrl;
  doc.head.appendChild(link);
}

/**
 * 注册原生 SillyTavern 斜杠命令（不依赖酒馆助手即可在快捷回复与宏中调用）
 */
function registerNativeSlashCommands() {
  const ctx = getSTContext();
  if (!ctx || !ctx.SlashCommandParser || !ctx.SlashCommand) return;
  try {
    const { SlashCommandParser, SlashCommand } = ctx;
    const cmds = [
      {
        name: 'smartpoll',
        helpString: '打开或关闭智能轮询控制面板',
        callback: () => {
          togglePanel();
          return '';
        },
      },
      {
        name: 'smartpoll-toggle',
        helpString: '启动或暂停智能轮询',
        callback: () => {
          togglePollingDirect();
          return getState().pollingEnabled ? 'enabled' : 'paused';
        },
      },
      {
        name: 'smartpoll-next',
        helpString: '立即步进切换到轮询队列下一节点',
        callback: async () => {
          await stepToNextQueueNode();
          return '';
        },
      },
      {
        name: 'smartpoll-judge',
        helpString: '立即触发一次外置 AI 裁判诊断与调度',
        callback: async () => {
          await triggerAiJudge({ triggerLabel: '斜杠命令触发' });
          return '';
        },
      },
    ];

    cmds.forEach((c) => {
      try {
        if (SlashCommandParser.commands && SlashCommandParser.commands[c.name]) return;
        SlashCommandParser.addCommandObject(
          SlashCommand.fromProps({
            name: c.name,
            callback: c.callback,
            helpString: c.helpString,
            returns: 'status',
          }),
        );
      } catch (_) {}
    });
  } catch (_) {}
}

/**
 * 绑定酒馆核心事件与故障自动切换钩子
 */
function bindTavernEvents() {
  const win = getHostWindow();
  const ctx = getSTContext();
  const eventTypes = getTavernEventTypes();

  const onMessageReceived = () => {
    // 防止在旧脚本与扩展短暂过渡期或重复事件下同一消息双触发
    const now = Date.now();
    if (now - lastHandledMessageStamp < 350) return;
    lastHandledMessageStamp = now;

    let lastMes = '';
    try {
      const liveCtx = getSTContext();
      const chat = (liveCtx && liveCtx.chat) || [];
      if (chat.length > 0) {
        lastMes = String(chat[chat.length - 1].mes || '');
      }
    } catch (_) {}
    advancePollingTurn(lastMes);
  };

  const onAppReady = () => {
    mountWandMenuEntry();
    mountExtensionDrawer(import.meta.url);
    hydrateFromTavernSettingsAfterReady();
    refreshTavernSecretState();
    applyPanelThemeAttr();
    syncFloatingBallInPlace();
    syncExtensionDrawerInPlace();
    renderActiveTabIfNeeded();
  };

  const onSettingsUpdated = () => {
    applyPanelThemeAttr();
  };

  if (ctx && ctx.eventSource) {
    const es = ctx.eventSource;
    if (eventTypes.MESSAGE_RECEIVED) {
      es.on(eventTypes.MESSAGE_RECEIVED, onMessageReceived);
      runtimeCleanupFns.push(() => {
        if (typeof es.removeListener === 'function') {
          es.removeListener(eventTypes.MESSAGE_RECEIVED, onMessageReceived);
        }
      });
    }
    if (eventTypes.APP_READY) {
      es.on(eventTypes.APP_READY, onAppReady);
      runtimeCleanupFns.push(() => {
        if (typeof es.removeListener === 'function') {
          es.removeListener(eventTypes.APP_READY, onAppReady);
        }
      });
    }
    if (eventTypes.SETTINGS_UPDATED) {
      es.on(eventTypes.SETTINGS_UPDATED, onSettingsUpdated);
      runtimeCleanupFns.push(() => {
        if (typeof es.removeListener === 'function') {
          es.removeListener(eventTypes.SETTINGS_UPDATED, onSettingsUpdated);
        }
      });
    }
  }

  // 兼容：若用户保留了酒馆助手按钮，则继续响应旧按钮事件
  if (typeof win.eventOn === 'function' && typeof win.getButtonEvent === 'function') {
    try {
      win.eventOn(win.getButtonEvent('🎛️ 智能轮询'), () => togglePanel());
      win.eventOn(win.getButtonEvent('▶️ 启停轮询'), () => togglePollingDirect());
      win.eventOn(win.getButtonEvent('⏭️ 步进切换'), () => stepToNextQueueNode());
      win.eventOn(win.getButtonEvent('🧠 AI裁判'), () =>
        triggerAiJudge({ triggerLabel: '助手按钮触发' }),
      );
    } catch (_) {}
  }

  // 报错自动切下一节点 (failoverEnabled)：监听对话补全生成接口 HTTP >= 400 及断网/反代异常（带 2.5s 防抖，忽略手动中止 AbortError）
  const triggerFailoverWithCooldown = (reasonText, toastMsg) => {
    const st = getState();
    if (!st.pollingEnabled || !st.failoverEnabled) return;
    const now = Date.now();
    if (now - lastFailoverStamp < 2500) return;
    lastFailoverStamp = now;
    uiState.statusBannerText = `⚠️ ${reasonText}，已自动故障切换下一节点`;
    showToast('warning', toastMsg, '⚡ 智能轮询故障切换', { timeOut: 2200 });
    stepToNextQueueNode('', `报错自动切换(${reasonText})`);
  };

  const origFetch = win.fetch;
  if (typeof origFetch === 'function' && !win.__ST_SMART_POLLING_FETCH_WRAPPED__) {
    win.__ST_SMART_POLLING_FETCH_WRAPPED__ = true;
    const wrappedFetch = async function (...args) {
      const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
      const isGenerateReq = reqUrl.includes('/api/backends/chat-completions/generate');
      try {
        const response = await origFetch.apply(this, args);
        if (isGenerateReq && response && !response.ok && response.status >= 400) {
          try {
            triggerFailoverWithCooldown(
              `HTTP ${response.status}`,
              `HTTP ${response.status}，已自动切换到下一轮询节点`,
            );
          } catch (_) {}
        }
        return response;
      } catch (err) {
        if (isGenerateReq && (!err || err.name !== 'AbortError')) {
          try {
            triggerFailoverWithCooldown(
              '网络/反代连接异常',
              '连接中断或反代未响应，已自动切换到下一轮询节点',
            );
          } catch (_) {}
        }
        throw err;
      }
    };
    win.fetch = wrappedFetch;
    runtimeCleanupFns.push(() => {
      if (win.fetch === wrappedFetch) {
        win.fetch = origFetch;
      }
      win.__ST_SMART_POLLING_FETCH_WRAPPED__ = false;
    });
  }
}

/**
 * 彻底卸载清理（供热重载或旧脚本冲突处理调用）
 */
export function destroyExtension() {
  cancelPendingSaveTimer();
  while (runtimeCleanupFns.length > 0) {
    const fn = runtimeCleanupFns.pop();
    try {
      if (fn) fn();
    } catch (_) {}
  }
  unmountPanelDOM();
  unmountFloatingBallDOM();
  unmountDrawerAndMenuEntries();
  resetAllFingerprints();
  initialized = false;
}

/**
 * 启动扩展主流程
 */
export async function initExtension() {
  const win = getHostWindow();

  // 若旧版酒馆助手脚本或旧实例已挂载，先执行它的清理函数防止双份悬浮球/面板冲突
  if (typeof win.__ST_PRESET_ROUTER_CLEANUP__ === 'function') {
    try {
      win.__ST_PRESET_ROUTER_CLEANUP__();
    } catch (e) {
      console.warn('[SmartPolling] 清理旧版脚本实例异常:', e);
    }
  }

  if (initialized) {
    destroyExtension();
  }
  initialized = true;

  ensureStylesheetLoaded();

  // 注册状态同步回调
  const unsub = onStateChange(() => {
    syncHeaderAndBadgesInPlace();
    syncFloatingBallInPlace();
    syncExtensionDrawerInPlace();
  });
  runtimeCleanupFns.push(unsub);

  registerUiRefreshHook(() => {
    renderActiveTabIfNeeded();
    syncExtensionDrawerInPlace();
  });

  // 挂载 UI 与入口
  mountPanelDOM();
  mountFloatingBallDOM({
    onTogglePanel: () => togglePanel(),
    onTogglePolling: () => togglePollingDirect(),
  });
  mountWandMenuEntry();
  await mountExtensionDrawer(import.meta.url);

  // 注册原生事件与斜杠命令
  bindTavernEvents();
  registerNativeSlashCommands();

  // 异步刷新密钥库并在酒馆完全就绪后执行二次无感继承校验
  refreshTavernSecretState();
  const hydrateTimer = setTimeout(() => {
    if (hydrateFromTavernSettingsAfterReady()) {
      applyPanelThemeAttr();
      syncFloatingBallInPlace();
      syncExtensionDrawerInPlace();
      renderActiveTabIfNeeded();
    }
  }, 400);
  runtimeCleanupFns.push(() => clearTimeout(hydrateTimer));

  // 暴露标准清理与调试接口
  win.__ST_PRESET_ROUTER_CLEANUP__ = destroyExtension;
  win.__ST_SMART_POLLING_EXT__ = {
    version: VERSION,
    openPanel: () => togglePanel(true),
    closePanel: () => togglePanel(false),
    togglePanel,
    togglePolling: togglePollingDirect,
    stepNext: stepToNextQueueNode,
    runJudge: triggerAiJudge,
    getState,
    destroy: destroyExtension,
  };
}

// ============================================================================
// 自动引导：兼容 SillyTavern / TauriTavern 原生加载与独立调试环境
// ============================================================================
const $ = getJQuery();
if (typeof $ === 'function') {
  $(() => {
    initExtension();
  });
} else if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    initExtension();
  });
} else {
  initExtension();
}
