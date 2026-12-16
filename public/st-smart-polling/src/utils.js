/**
 * 通用纯函数工具集
 */

/**
 * 深拷贝 JSON 可序列化对象
 * @template T
 * @param {T} obj
 * @returns {T}
 */
export function cloneDeep(obj) {
  try {
    return JSON.parse(JSON.stringify(obj));
  } catch (_) {
    return obj;
  }
}

/**
 * HTML 安全转义
 * @param {unknown} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 提取短域名用于 UI 紧凑展示
 * @param {string} rawUrl
 * @returns {string}
 */
export function formatShortUrlHost(rawUrl) {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl);
    return u.hostname;
  } catch (_) {
    return String(rawUrl).replace(/^https?:\/\//i, '').split('/')[0];
  }
}

/**
 * 根据模型名或方案名自动推断 API 分组
 * @param {string} modelStr
 * @param {string} nameStr
 * @returns {string}
 */
export function guessApiGroupByModel(modelStr, nameStr) {
  const s = `${modelStr || ''} ${nameStr || ''}`.toLowerCase();
  if (s.includes('gemini') || s.includes('vertex')) return 'GEMINI';
  if (s.includes('claude') || s.includes('opus') || s.includes('sonnet')) return 'Claude';
  if (
    s.includes('glm') ||
    s.includes('deepseek') ||
    s.includes('qwen') ||
    s.includes('kimi') ||
    s.includes('doubao') ||
    s.includes('ernie')
  ) {
    return '国模';
  }
  return '';
}

/**
 * 解析 CSS 颜色值 (#hex / rgb / rgba) 为 RGB 对象
 * @param {string} rawStr
 * @returns {{ r: number, g: number, b: number, a: number } | null}
 */
export function parseColorToRgbObj(rawStr) {
  if (!rawStr) return null;
  const s = String(rawStr).trim();
  const rgbaM = s.match(
    /rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d+(?:\.\d+)?))?\s*\)/i,
  );
  if (rgbaM) {
    return {
      r: Math.min(255, Math.max(0, Math.round(Number(rgbaM[1])))),
      g: Math.min(255, Math.max(0, Math.round(Number(rgbaM[2])))),
      b: Math.min(255, Math.max(0, Math.round(Number(rgbaM[3])))),
      a: rgbaM[4] !== undefined ? Number(rgbaM[4]) : 1,
    };
  }
  const hexM = s.match(/^#([0-9a-f]{3,8})$/i);
  if (hexM) {
    const h = hexM[1];
    if (h.length === 3 || h.length === 4) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: 1,
      };
    }
    if (h.length === 6 || h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: 1,
      };
    }
  }
  return null;
}

/**
 * 渲染 {{key}} 占位符模板
 * @param {string} tpl
 * @param {Record<string, string | number>} vars
 * @returns {string}
 */
export function formatVitalTemplate(tpl, vars) {
  let s = String(tpl || '');
  Object.keys(vars).forEach((k) => {
    s = s.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(vars[k]));
  });
  return s;
}
