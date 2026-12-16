/**
 * 贴边半隐藏极简吸附悬浮球（单击开关面板 · 双击启停轮询 · 支持拖拽贴边）
 */

import { DEFAULT_STATE } from '../constants.js';
import { getHostDocument, getHostWindow } from '../context.js';
import { fingerprints, getState, saveState } from '../state.js';
import { escapeHtml } from '../utils.js';

/** @type {Array<() => void>} */
const ballCleanupFns = [];

export function syncFloatingBallInPlace() {
  const doc = getHostDocument();
  const ball = doc.getElementById('st-pr-floating-ball');
  if (!ball) return;

  const state = getState();
  const fb = state.floatingBall || DEFAULT_STATE.floatingBall;
  const fp = [
    fb.enabled,
    fb.size,
    fb.opacity,
    fb.customImage,
    fb.dockSide,
    fb.topPercent,
    state.pollingEnabled,
  ].join('|');
  if (fingerprints.floatingBall === fp) return;
  fingerprints.floatingBall = fp;

  if (!fb.enabled) {
    ball.style.display = 'none';
    return;
  }

  const sizePx = Math.max(32, Math.min(76, Number(fb.size) || 40));
  ball.style.display = 'flex';
  ball.style.width = `${sizePx}px`;
  ball.style.height = `${sizePx}px`;
  ball.style.opacity = String(Math.max(0.25, Math.min(1, Number(fb.opacity) || 0.88)));
  ball.style.top = `${Math.max(5, Math.min(90, Number(fb.topPercent) || 35))}vh`;

  const side = fb.dockSide === 'left' ? 'left' : 'right';
  ball.setAttribute('data-dock', side);
  ball.classList.toggle('st-pr-ball-active', Boolean(state.pollingEnabled));

  if (fb.customImage) {
    ball.innerHTML = `<img src="${escapeHtml(fb.customImage)}" alt="Smart Polling" style="width:100%;height:100%;object-fit:cover;pointer-events:none;" />`;
  } else {
    const dotColor = state.pollingEnabled ? '#48a878' : '#9aa5a0';
    const svgSize = Math.round(sizePx * 0.56);
    ball.innerHTML =
      `<svg width="${svgSize}" height="${svgSize}" viewBox="0 0 24 24" fill="none" style="pointer-events:none;flex-shrink:0;">` +
      '<path d="M5.5 9.5L4.5 4.8L9 7.2C10 6.8 11 6.6 12 6.6C13 6.6 14 6.8 15 7.2L19.5 4.8L18.5 9.5C19.6 10.9 20.2 12.6 20.2 14.5C20.2 18.6 16.5 21.5 12 21.5C7.5 21.5 3.8 18.6 3.8 14.5C3.8 12.6 4.4 10.9 5.5 9.5Z" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>' +
      `<circle cx="12" cy="14.5" r="2.8" fill="${dotColor}"/>` +
      '</svg>';
  }
}

/**
 * 挂载悬浮球并绑定拖拽与单双击事件
 * @param {{ onTogglePanel: () => void, onTogglePolling: () => void }} handlers
 */
export function mountFloatingBallDOM(handlers) {
  const doc = getHostDocument();
  const win = getHostWindow();
  let ball = doc.getElementById('st-pr-floating-ball');
  if (ball) return ball;

  ball = doc.createElement('div');
  ball.id = 'st-pr-floating-ball';
  ball.title = '单击：打开/关闭智能轮询面板 | 双击：启动/暂停轮询';
  doc.body.appendChild(ball);

  let startX = 0;
  let startY = 0;
  let startLeft = 0;
  let startTop = 0;
  let dragging = false;
  let moved = false;
  let lastTapTime = 0;
  let singleTapTimer = null;
  let lastTouchEndTime = 0;

  function ptXY(ev) {
    if (ev.touches && ev.touches.length > 0) {
      return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    }
    if (ev.changedTouches && ev.changedTouches.length > 0) {
      return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
    }
    return { x: ev.clientX, y: ev.clientY };
  }

  function onDown(ev) {
    if (ev.type === 'mousedown') {
      if (ev.button !== 0) return;
      if (Date.now() - lastTouchEndTime < 400) return;
    }
    const pt = ptXY(ev);
    startX = pt.x;
    startY = pt.y;
    const rect = ball.getBoundingClientRect();
    startLeft = rect.left;
    startTop = rect.top;
    dragging = true;
    moved = false;
  }

  function onMove(ev) {
    if (!dragging) return;
    const pt = ptXY(ev);
    const dx = pt.x - startX;
    const dy = pt.y - startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      moved = true;
    }
    if (moved) {
      if (ev.cancelable) ev.preventDefault();
      ball.classList.add('st-pr-ball-dragging');
      ball.removeAttribute('data-dock');
      const sz = ball.offsetWidth || 40;
      ball.style.left = `${Math.max(0, Math.min(win.innerWidth - sz, startLeft + dx))}px`;
      ball.style.right = 'auto';
      ball.style.top = `${Math.max(10, Math.min(win.innerHeight - sz - 10, startTop + dy))}px`;
    }
  }

  function onUp(ev) {
    if (ev && ev.type === 'touchend') {
      lastTouchEndTime = Date.now();
    }
    if (!dragging) return;
    dragging = false;
    ball.classList.remove('st-pr-ball-dragging');

    if (moved) {
      const state = getState();
      const rect = ball.getBoundingClientRect();
      state.floatingBall.dockSide =
        rect.left + rect.width / 2 < win.innerWidth / 2 ? 'left' : 'right';
      state.floatingBall.topPercent = Math.round(
        (rect.top / Math.max(1, win.innerHeight)) * 100,
      );
      ball.style.left = '';
      ball.style.right = '';
      fingerprints.floatingBall = '';
      saveState();
      syncFloatingBallInPlace();
      return;
    }

    const now = Date.now();
    if (now - lastTapTime < 280) {
      if (singleTapTimer) {
        clearTimeout(singleTapTimer);
        singleTapTimer = null;
      }
      lastTapTime = 0;
      handlers.onTogglePolling();
    } else {
      lastTapTime = now;
      if (singleTapTimer) clearTimeout(singleTapTimer);
      singleTapTimer = setTimeout(() => {
        singleTapTimer = null;
        lastTapTime = 0;
        handlers.onTogglePanel();
      }, 260);
    }
  }

  ball.addEventListener('mousedown', onDown);
  win.addEventListener('mousemove', onMove, { passive: false });
  win.addEventListener('mouseup', onUp);
  ball.addEventListener('touchstart', onDown, { passive: true });
  win.addEventListener('touchmove', onMove, { passive: false });
  win.addEventListener('touchend', onUp);

  ballCleanupFns.push(() => {
    if (singleTapTimer) clearTimeout(singleTapTimer);
    win.removeEventListener('mousemove', onMove);
    win.removeEventListener('mouseup', onUp);
    win.removeEventListener('touchmove', onMove);
    win.removeEventListener('touchend', onUp);
    ball.remove();
  });

  syncFloatingBallInPlace();
  return ball;
}

export function unmountFloatingBallDOM() {
  while (ballCleanupFns.length > 0) {
    const fn = ballCleanupFns.pop();
    try {
      if (fn) fn();
    } catch (_) {}
  }
  const ball = getHostDocument().getElementById('st-pr-floating-ball');
  if (ball) ball.remove();
}
