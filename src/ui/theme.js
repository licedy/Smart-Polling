/**
 * 面板三主题切换（日间 / 夜间 / 跟随酒馆 SmartTheme）
 */

import { getHostDocument, getHostWindow } from '../context.js';
import { getState } from '../state.js';
import { parseColorToRgbObj } from '../utils.js';

export function applyPanelThemeAttr() {
  const doc = getHostDocument();
  const win = getHostWindow();
  const panel = doc.getElementById('st-pr-floating-panel');
  if (!panel) return;

  const state = getState();
  const mode = state.uiTheme || 'night';
  panel.setAttribute('data-theme', mode);

  if (mode !== 'follow') {
    panel.style.removeProperty('--st-pr-bg');
    panel.style.removeProperty('--st-pr-panel');
    panel.style.removeProperty('--st-pr-border');
    panel.style.removeProperty('--st-pr-text');
    panel.style.removeProperty('--st-pr-quote');
    return;
  }

  try {
    const cs = win.getComputedStyle(doc.documentElement);
    const bodyRaw = cs.getPropertyValue('--SmartThemeBodyColor') || '';
    const quoteRaw = cs.getPropertyValue('--SmartThemeQuoteColor') || '';
    const tintRaw = cs.getPropertyValue('--SmartThemeBlurTintColor') || '';
    const chatTintRaw = cs.getPropertyValue('--SmartThemeChatTintColor') || '';

    const bodyRgb = parseColorToRgbObj(bodyRaw) || { r: 55, g: 50, b: 54 };
    const bodyLum = (bodyRgb.r * 299 + bodyRgb.g * 587 + bodyRgb.b * 114) / 1000;
    const isLightTheme = bodyLum < 145;

    const baseBg = isLightTheme ? { r: 246, g: 241, b: 243 } : { r: 30, g: 33, b: 38 };
    const basePanel = isLightTheme ? { r: 255, g: 253, b: 254 } : { r: 40, g: 44, b: 50 };

    const tintRgb = parseColorToRgbObj(tintRaw) || parseColorToRgbObj(chatTintRaw);
    let finalBg = baseBg;
    let finalPanel = basePanel;

    if (
      tintRgb &&
      !(tintRgb.r === 0 && tintRgb.g === 0 && tintRgb.b === 0 && tintRgb.a === 0)
    ) {
      const mixWeight = 0.35;
      finalBg = {
        r: Math.round(baseBg.r * (1 - mixWeight) + tintRgb.r * mixWeight),
        g: Math.round(baseBg.g * (1 - mixWeight) + tintRgb.g * mixWeight),
        b: Math.round(baseBg.b * (1 - mixWeight) + tintRgb.b * mixWeight),
      };
      finalPanel = {
        r: Math.round(basePanel.r * (1 - mixWeight * 0.7) + tintRgb.r * (mixWeight * 0.7)),
        g: Math.round(basePanel.g * (1 - mixWeight * 0.7) + tintRgb.g * (mixWeight * 0.7)),
        b: Math.round(basePanel.b * (1 - mixWeight * 0.7) + tintRgb.b * (mixWeight * 0.7)),
      };
    }

    const quoteRgb = parseColorToRgbObj(quoteRaw);
    const solidText = `rgb(${bodyRgb.r}, ${bodyRgb.g}, ${bodyRgb.b})`;
    const solidQuote = quoteRgb
      ? `rgb(${quoteRgb.r}, ${quoteRgb.g}, ${quoteRgb.b})`
      : isLightTheme
        ? '#9c5f78'
        : '#93ada0';

    panel.style.setProperty('--st-pr-bg', `rgb(${finalBg.r}, ${finalBg.g}, ${finalBg.b})`);
    panel.style.setProperty(
      '--st-pr-panel',
      `rgb(${finalPanel.r}, ${finalPanel.g}, ${finalPanel.b})`,
    );
    panel.style.setProperty('--st-pr-text', solidText);
    panel.style.setProperty('--st-pr-quote', solidQuote);
    panel.style.setProperty(
      '--st-pr-border',
      isLightTheme ? 'rgba(150, 125, 135, 0.26)' : 'rgba(155, 165, 175, 0.22)',
    );
  } catch (_) {}
}
