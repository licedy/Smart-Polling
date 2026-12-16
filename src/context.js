/**
 * SillyTavern / TauriTavern 宿主环境适配层
 * 优先使用官方 SillyTavern.getContext()，避免硬编码相对路径导入导致不同目录深度或 TauriTavern 改版失效。
 */

/**
 * 获取主窗口对象（原生第三方扩展直接运行在主窗口，同时兼容嵌套测试环境）
 * @returns {Window & Record<string, any>}
 */
export function getHostWindow() {
  return /** @type {any} */ (window);
}

/**
 * 获取主文档对象
 * @returns {Document}
 */
export function getHostDocument() {
  return document;
}

/**
 * 获取 jQuery 实例（若酒馆已加载）
 * @returns {any}
 */
export function getJQuery() {
  const win = getHostWindow();
  return win.jQuery || win.$ || null;
}

/**
 * 获取 SillyTavern 上下文对象
 * @returns {Record<string, any> | null}
 */
export function getSTContext() {
  try {
    const win = getHostWindow();
    if (win.SillyTavern && typeof win.SillyTavern.getContext === 'function') {
      return win.SillyTavern.getContext();
    }
  } catch (_) {}
  return null;
}

/**
 * 获取酒馆请求头（含 CSRF Token）
 * @returns {Record<string, string>}
 */
export function getTavernRequestHeaders() {
  try {
    const ctx = getSTContext();
    if (ctx && typeof ctx.getRequestHeaders === 'function') {
      return ctx.getRequestHeaders();
    }
  } catch (_) {}
  return { 'Content-Type': 'application/json' };
}

/**
 * 获取酒馆事件类型枚举（兼容新旧 ST 命名 eventTypes / event_types）
 * @returns {Record<string, string>}
 */
export function getTavernEventTypes() {
  const ctx = getSTContext();
  return (ctx && (ctx.eventTypes || ctx.event_types)) || {};
}

/**
 * 触发原生 DOM / jQuery 输入与变更事件
 * @param {HTMLElement | null} el
 */
export function triggerNativeChange(el) {
  if (!el) return;
  const $ = getJQuery();
  try {
    if ($ && typeof $(el).trigger === 'function') {
      $(el).trigger('input').trigger('change');
      return;
    }
  } catch (_) {}
  try {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } catch (_) {}
}

/**
 * 安全执行酒馆斜杠命令（优先使用原生 SillyTavern context API，兼容旧酒馆助手 triggerSlash）
 * @param {string} command
 * @returns {Promise<any>}
 */
export async function executeTavernSlash(command) {
  const ctx = getSTContext();
  try {
    if (ctx && typeof ctx.executeSlashCommandsWithOptions === 'function') {
      return await ctx.executeSlashCommandsWithOptions(command);
    }
    if (ctx && typeof ctx.executeSlashCommands === 'function') {
      return await ctx.executeSlashCommands(command);
    }
  } catch (_) {}
  const win = getHostWindow();
  try {
    if (typeof win.triggerSlash === 'function') {
      return await win.triggerSlash(command);
    }
  } catch (_) {}
  return null;
}

/**
 * 显示酒馆轻提示（Toastr）
 * @param {'info' | 'success' | 'warning' | 'error'} type
 * @param {string} message
 * @param {string} [title]
 * @param {Record<string, any>} [options]
 */
export function showToast(type, message, title, options) {
  const win = getHostWindow();
  try {
    if (win.toastr && typeof win.toastr[type] === 'function') {
      win.toastr[type](message, title, options);
    }
  } catch (_) {}
}
