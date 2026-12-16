/**
 * 酒馆原生扩展抽屉 (#extensions_settings2 / #extensions_settings) 与魔法棒菜单 (#extensionsMenu) 挂载器
 */

import { VERSION } from '../constants.js';
import { getHostDocument, getHostWindow } from '../context.js';
import { stepToNextQueueNode, togglePollingDirect, triggerAiJudge } from '../polling.js';
import {
  fingerprints,
  getMigrationInfo,
  getProfileById,
  getState,
  saveState,
  syncActiveQueuePlanItems,
} from '../state.js';
import { renderActiveTabIfNeeded, togglePanel } from './panel.js';

const FALLBACK_DRAWER_HTML = `
<div id="st-smart-polling-settings" class="st-pr-extension-settings">
  <div class="inline-drawer">
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>智能轮询 (Smart Polling)</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content">
      <div class="st-pr-drawer-body">
        <div class="st-pr-drawer-status" id="st-pr-drawer-status-text"></div>
        <div class="st-pr-drawer-actions">
          <button type="button" class="menu_button" id="st-pr-drawer-open-panel">打开控制面板</button>
          <button type="button" class="menu_button" id="st-pr-drawer-toggle-polling">启动 / 暂停轮询</button>
          <button type="button" class="menu_button" id="st-pr-drawer-step-next">立即步进下一节点</button>
          <button type="button" class="menu_button" id="st-pr-drawer-run-judge">触发 AI 裁判</button>
        </div>
        <div class="st-pr-drawer-toggles">
          <label class="checkbox_label">
            <input type="checkbox" id="st-pr-drawer-ball-enabled" />
            <span>显示边缘吸附悬浮球（单击开关面板 · 双击启停轮询）</span>
          </label>
          <label class="checkbox_label">
            <input type="checkbox" id="st-pr-drawer-preset-only" />
            <span>只轮询预设（保持当前 API 不变）</span>
          </label>
        </div>
        <div class="st-pr-drawer-hint" id="st-pr-drawer-migration-text"></div>
      </div>
    </div>
  </div>
</div>
`;

export function syncExtensionDrawerInPlace() {
  const doc = getHostDocument();
  const root = doc.getElementById('st-smart-polling-settings');
  if (!root) return;

  const state = getState();
  const plan = syncActiveQueuePlanItems();
  const activeNode = state.queue[state.currentQueueIndex];
  const activeProf = activeNode ? getProfileById(activeNode.profileId) : null;
  const mig = getMigrationInfo();

  const statusEl = doc.getElementById('st-pr-drawer-status-text');
  if (statusEl) {
    statusEl.textContent =
      `状态：${state.pollingEnabled ? '运行中' : '已暂停'} · ` +
      `版本：v${VERSION} · ` +
      `当前队列：${plan ? plan.name : '默认'} · ` +
      `节点：${activeProf ? activeProf.name : '无'} · ` +
      `累计切换：${state.totalSwitchesCount || 0} 次`;
  }

  const toggleBtn = doc.getElementById('st-pr-drawer-toggle-polling');
  if (toggleBtn) {
    toggleBtn.textContent = state.pollingEnabled ? '⏸ 暂停轮询' : '▶️ 启动轮询';
  }

  const ballChk = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('st-pr-drawer-ball-enabled')
  );
  if (ballChk) ballChk.checked = Boolean(state.floatingBall && state.floatingBall.enabled);

  const presetOnlyChk = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('st-pr-drawer-preset-only')
  );
  if (presetOnlyChk) presetOnlyChk.checked = Boolean(state.presetOnlyMode);

  const migEl = doc.getElementById('st-pr-drawer-migration-text');
  if (migEl) {
    migEl.innerHTML = `${mig.summary}<br/>支持原生斜杠命令：<code>/smartpoll</code>、<code>/smartpoll-toggle</code>、<code>/smartpoll-next</code>、<code>/smartpoll-judge</code>`;
  }
}

export async function mountExtensionDrawer(baseUrl) {
  const doc = getHostDocument();
  const win = getHostWindow();
  if (doc.getElementById('st-smart-polling-settings')) {
    syncExtensionDrawerInPlace();
    return;
  }

  const container =
    doc.getElementById('extensions_settings2') || doc.getElementById('extensions_settings');
  if (!container) return;

  let html = FALLBACK_DRAWER_HTML;
  if (baseUrl) {
    try {
      const res = await win.fetch(new URL('./settings.html', baseUrl).href);
      if (res && res.ok) {
        const fetched = await res.text();
        if (fetched && fetched.includes('st-smart-polling-settings')) {
          html = fetched;
        }
      }
    } catch (_) {}
  }

  const wrapper = doc.createElement('div');
  wrapper.innerHTML = html.trim();
  const drawerRoot = wrapper.firstElementChild;
  if (!drawerRoot) return;
  container.appendChild(drawerRoot);

  // 原生 inline-drawer 折叠支持（防止极简环境下酒馆全局 jQuery 委托尚未绑定）
  const header = drawerRoot.querySelector('.inline-drawer-toggle');
  const content = drawerRoot.querySelector('.inline-drawer-content');
  if (header && content && !win.jQuery) {
    header.addEventListener('click', () => {
      content.classList.toggle('open');
    });
  }

  const openBtn = doc.getElementById('st-pr-drawer-open-panel');
  if (openBtn) openBtn.addEventListener('click', () => togglePanel(true));

  const toggleBtn = doc.getElementById('st-pr-drawer-toggle-polling');
  if (toggleBtn) toggleBtn.addEventListener('click', () => togglePollingDirect());

  const stepBtn = doc.getElementById('st-pr-drawer-step-next');
  if (stepBtn) stepBtn.addEventListener('click', () => stepToNextQueueNode());

  const judgeBtn = doc.getElementById('st-pr-drawer-run-judge');
  if (judgeBtn) judgeBtn.addEventListener('click', () => triggerAiJudge({ triggerLabel: '扩展面板触发' }));

  const ballChk = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('st-pr-drawer-ball-enabled')
  );
  if (ballChk) {
    ballChk.addEventListener('change', () => {
      const st = getState();
      st.floatingBall.enabled = Boolean(ballChk.checked);
      fingerprints.floatingBall = '';
      saveState();
      renderActiveTabIfNeeded();
    });
  }

  const presetOnlyChk = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('st-pr-drawer-preset-only')
  );
  if (presetOnlyChk) {
    presetOnlyChk.addEventListener('change', () => {
      const st = getState();
      st.presetOnlyMode = Boolean(presetOnlyChk.checked);
      saveState();
      renderActiveTabIfNeeded();
    });
  }

  syncExtensionDrawerInPlace();
}

export function mountWandMenuEntry() {
  const doc = getHostDocument();
  const oldQrWrap = doc.getElementById('st-pr-qr-wrap');
  if (oldQrWrap) oldQrWrap.remove();

  const extMenu = doc.querySelector('#extensionsMenu');
  if (extMenu && !doc.getElementById('st-pr-wand-entry')) {
    const item = doc.createElement('div');
    item.id = 'st-pr-wand-entry';
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.tabIndex = 0;
    item.innerHTML = `
      <div class="fa-solid fa-sliders extensionsMenuExtensionButton"></div>
      <span>智能轮询</span>
    `;
    item.addEventListener('click', () => {
      togglePanel();
    });
    extMenu.appendChild(item);
  }
}

export function unmountDrawerAndMenuEntries() {
  const doc = getHostDocument();
  const drawer = doc.getElementById('st-smart-polling-settings');
  if (drawer) drawer.remove();
  const wand = doc.getElementById('st-pr-wand-entry');
  if (wand) wand.remove();
  const qr = doc.getElementById('st-pr-qr-wrap');
  if (qr) qr.remove();
}
